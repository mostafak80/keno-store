/**
 * MOX STORE — WhatsApp Ordering Engine & Clipboard Utilities
 * Solves single-service and multi-item cart ordering,
 * generates unique order tracking IDs, and handles clipboard fallbacks.
 */
(function (root) {
  'use strict';

  const MoxOrder = {
    // Receipts are untrusted even when loaded from the admin's database.
    safeReceiptUrl(value) {
      return typeof value === 'string' && value.length <= 700000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : '';
    },
    /** Gives an order from the cloud a predictable shape, so one bad record can never break the admin list. */
    normalizeOrder(raw) {
      const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
      if (!isObject(raw)) return null;
      const text = (v, max) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
      const amount = v => { const n = Number(v); return typeof v !== 'object' && Number.isFinite(n) && n >= 0 && n <= 10000000 ? n : 0; };
      const list = Array.isArray(raw.items) ? raw.items : [];
      const items = list.filter(isObject).map(it => ({
        ...it,
        serviceId: text(it.serviceId, 80), planId: text(it.planId, 80),
        serviceName: text(it.serviceName, 200), planLabel: text(it.planLabel, 1000),
        quantity: Math.min(99, Math.max(1, Math.trunc(Number(it.quantity)) || 1)),
        price: amount(it.price),
        fulfillment: (Array.isArray(it.fulfillment) ? it.fulfillment : []).filter(isObject).slice(0, 20)
          .map(f => ({ id: text(f.id, 80), label: text(f.label, 200), value: text(f.value, 1000) }))
      }));
      const order = { ...raw, items, id: text(raw.id, 80), total: amount(raw.total) };
      for (const [key, max] of Object.entries({ dateStr: 100, paymentMethod: 300, customerName: 200, customerEmail: 200, customerAccount: 12000, customerPhone: 40, transferNumber: 100, notes: 2000, serviceName: 200, planLabel: 1000 })) {
        if (key in raw) order[key] = text(raw[key], max);
      }
      order.status = ['pending', 'paid', 'processing', 'delivered', 'cancelled'].includes(raw.status) ? raw.status : 'pending';
      if (items.length !== list.length || amount(raw.total) !== raw.total) order.malformed = true;
      return order;
    },
    /** Whether a discount code was active, unexpired on the order's Cairo day and over its minimum. */
    promoApplied(promo, order, total) {
      if (promo.active === false || (promo.minTotal && total < promo.minTotal)) return false;
      if (!promo.expires) return true;
      // createdAt is stamped by the server; timestamp comes from the customer's device.
      const placed = order.createdAt?.toMillis?.() ?? (order.createdAt?.seconds * 1000 || Number(order.timestamp) || Date.now());
      return new Date(placed).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) <= promo.expires;
    },
    /** Returns { expected } when an open order asks for less than the current catalog price, else null. */
    priceCheck(order, catalog) {
      if (!order || !['pending', 'paid'].includes(order.status || 'pending') || !Array.isArray(order.items)) return null;
      let expected = 0;
      for (const it of order.items) {
        const plan = catalog?.services?.find(s => s.id === it.serviceId)?.plans?.find(p => p.id === it.planId);
        if (plan) expected += plan.price * (it.quantity || 1);
      }
      const code = String(order.notes || '').match(/كود الخصم: ([A-Z0-9-]{3,20})/)?.[1];
      const promo = code && (catalog?.settings?.promoCodes || []).find(p => p.code === code);
      // The notes are typed by the customer's browser, so the code must have been usable for this order.
      if (promo && root.MoxPromo && this.promoApplied(promo, order, expected)) expected -= root.MoxPromo.discountFor(promo, expected);
      return expected > 0 && order.total < expected ? { expected } : null;
    },
    isAvailable(service) {
      return Boolean(service && service.visible !== false && service.available !== false && service.status !== 'unavailable');
    },
    /**
     * Generates a unique, short order reference code (timestamp plus a random suffix; safe for repeated order creation).
     */
    generateOrderCode() {
      const bytes = new Uint8Array(4);
      if (root.crypto?.getRandomValues) root.crypto.getRandomValues(bytes);
      else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      return `MOX-${Date.now().toString(36).toUpperCase()}-${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    },

    /**
     * Normalizes a phone number to international WhatsApp format without leading + or 00.
     * @param {string} phone
     * @returns {string} Clean digits
     */
    cleanWhatsAppNumber(phone) {
      if (!phone) return '';
      let cleaned = String(phone).replace(/[^\d]/g, '');
      if (cleaned.startsWith('00')) {
        cleaned = cleaned.substring(2);
      }
      // Handle Egyptian local format 010... -> 2010... (11 digits starting with 01)
      if (/^01[0125]\d{8}$/.test(cleaned)) {
        cleaned = '2' + cleaned;
      }
      return cleaned;
    },

    /**
     * Validates whether a WhatsApp number contains a plausible international length.
     * @param {string} phone
     * @returns {boolean}
     */
    isValidWhatsAppNumber(phone) {
      const cleaned = this.cleanWhatsAppNumber(phone);
      return Boolean(cleaned && cleaned.length >= 8 && cleaned.length <= 16);
    },

    /**
     * Builds structured WhatsApp order message for a single service & plan.
     */
    buildOrderText(catalog, service, plan, options = {}) {
      const storeName = catalog?.settings?.storeName || 'MOX STORE';
      const orderCode = options.orderCode || this.generateOrderCode();

      const serviceName = service?.name || 'خدمة رقمية';
      const planName = plan ? plan.label : (options.quoteDetails && options.quoteDetails.trim() ? options.quoteDetails.trim() : 'خدمة حسب الطلب');
      const totalNum = plan ? Number(plan.price) : 0;
      const totalFormatted = plan ? `${totalNum.toLocaleString('en-US')} جنيه` : 'حسب المواصفات';

      let customerAccount = (options.customerAccount && options.customerAccount.trim())
        ? options.customerAccount.trim()
        : 'سيتم تزويدها في المحادثة';
      if (options.orderNote && options.orderNote.trim()) {
        customerAccount += `\nملاحظات إضافية: ${options.orderNote.trim()}`;
      }

      const pm = options.paymentMethod;
      const paymentInfo = pm ? `${pm.name}${pm.number ? ` (${pm.number})` : ''}` : 'فودافون كاش / إنستاباي';

      const lines = [
        `مرحبًا ${storeName}،`,
        'أرغب في تأكيد طلب جديد عبر الموقع:',
        '',
        `الخدمة: ${serviceName}`,
        `العرض: ${planName}`,
        `الإجمالي: ${totalFormatted}`,
        ...(options.promo ? [options.promo.line, `الإجمالي بعد الخصم: ${Number(options.promo.total).toLocaleString('en-US')} جنيه`] : []),
        '',
        'بيانات العميل والشحن:',
        customerAccount,
        '',
        `طريقة الدفع: ${paymentInfo}`,
        `كود الطلب: ${orderCode}`,
        options.trackingUrl ? `رابط متابعة الطلب (خاص بك): ${options.trackingUrl}` : '',
        '',
        'سيتم إرسال صورة إيصال التحويل في المحادثة لتأكيد وتنفيذ الطلب فورًا.'
      ];

      return lines.join('\n').normalize('NFC');
    },

    /**
     * Builds structured WhatsApp order message for multiple cart items.
     */
    buildCartOrderText(catalog, cartItems, options = {}) {
      const storeName = catalog?.settings?.storeName || 'MOX STORE';
      const orderCode = options.orderCode || this.generateOrderCode();

      let grandTotal = 0;
      const itemsList = (cartItems || []).map((item, index) => {
        const itemPrice = Number(item.plan?.price || 0);
        const qty = Number(item.quantity || 1);
        const itemTotal = itemPrice * qty;
        grandTotal += itemTotal;
        const srvName = item.service?.name || 'خدمة رقمية';
        const plnLabel = item.plan?.label || 'عرض';
        const fields = item.service?.fulfillment?.fields || [];
        const fulfillment = fields.filter(f => f.type !== 'password' && item.fields?.[f.id])
          .map(f => `   ${f.label}: ${item.fields[f.id]}`).join('\n');
        const details = fulfillment ? '\n' + fulfillment : '\n   بيانات التنفيذ: يتم الاتفاق عليها في المحادثة';
        if (item.service?.plans?.length === 0) return `${index + 1}. ${srvName} — ${plnLabel} (السعر يُحدد في المحادثة)${details}`;
        if (qty > 1) {
          return `${index + 1}. ${srvName} — ${plnLabel} (${qty} × ${itemPrice.toLocaleString('en-US')} ج.م = ${itemTotal.toLocaleString('en-US')} ج.م)${details}`;
        }
        return `${index + 1}. ${srvName} — ${plnLabel} (${itemPrice.toLocaleString('en-US')} ج.م)${details}`;
      });

      const hasQuote = (cartItems || []).some(item => item.service?.plans?.length === 0);
      const totalFormatted = `${Number(grandTotal).toLocaleString('en-US')} ج.م${hasQuote ? ' + خدمات تحتاج تسعيرًا قبل الدفع' : ''}`;

      let customerAccount = (options.customerAccount && options.customerAccount.trim())
        ? options.customerAccount.trim()
        : 'غير محدد (سيتم تزويده في المحادثة)';
      if (options.orderNote && options.orderNote.trim()) {
        customerAccount += `\nملاحظة: ${options.orderNote.trim()}`;
      }

      const pm = options.paymentMethod;
      const paymentInfo = pm ? `${pm.name}${pm.number ? ` (${pm.number})` : ''}` : 'فودافون كاش / إنستاباي';

      const lines = [
        `مرحبًا ${storeName}`,
        '',
        'طلب سلة جديد',
        '',
        `رقم الطلب: ${orderCode}`,
        options.trackingUrl ? `رابط متابعة الطلب (خاص بك): ${options.trackingUrl}` : '',
        '',
        'المنتجات المطلوبة:',
        itemsList.join('\n'),
        '',
        `إجمالي الطلب: ${totalFormatted}`,
        ...(options.promo ? [options.promo.line, `الإجمالي بعد الخصم: ${Number(options.promo.total).toLocaleString('en-US')} ج.م`] : []),
        '',
        `طريقة الدفع: ${paymentInfo}`,
        '',
        'بيانات كل حساب موضحة تحت الخدمة الخاصة به.',
        options.orderNote ? `ملاحظات الطلب: ${options.orderNote}` : '',
        '',
        'ملاحظة: سيتم إرسال صورة إثبات التحويل هنا في المحادثة.',
        '',
        'برجاء تأكيد الطلب والبدء في التنفيذ.'
      ];

      return lines.join('\n').normalize('NFC');
    },

    /**
     * Formats WhatsApp URL safely with NFC normalization and standard encodeURIComponent.
     * @param {string} phone
     * @param {string} text
     * @returns {string} https://wa.me/ URL
     */
    formatWhatsAppUrl(phone, text) {
      const whatsappNumber = this.cleanWhatsAppNumber(phone);
      if (!this.isValidWhatsAppNumber(whatsappNumber)) {
        throw new Error('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
      }
      const normalizedText = String(text || '').normalize('NFC');
      const encodedText = encodeURIComponent(normalizedText);
      return `https://wa.me/${whatsappNumber}?text=${encodedText}`;
    },

    /**
     * Builds the complete wa.me URL for a single order.
     */
    buildOrderUrl(catalog, serviceId, planId, options = {}) {
      const service = catalog?.services?.find(s => s.id === serviceId && s.visible);
      if (!service) throw new Error('الخدمة غير متاحة حاليًا.');

      const plan = service.plans?.find(p => p.id === planId && p.available) || null;
      if (service.plans?.length > 0 && !plan) {
        throw new Error('يرجى اختيار عرض متاح أولًا.');
      }

      const orderText = this.buildOrderText(catalog, service, plan, options);
      return this.formatWhatsAppUrl(catalog?.settings?.whatsapp, orderText);
    },

    /**
     * Builds the complete wa.me URL for cart multi-item checkout.
     */
    buildCartOrderUrl(catalog, cartItems, options = {}) {
      if (!cartItems || cartItems.length === 0) {
        throw new Error('سلة الطلبات فارغة.');
      }

      const orderText = this.buildCartOrderText(catalog, cartItems, options);
      return this.formatWhatsAppUrl(catalog?.settings?.whatsapp, orderText);
    },

    /**
     * Opens WhatsApp safely across mobile browsers (Android Chrome, iPhone Safari)
     * and desktop browsers without triggering popup blockers.
     * @param {string} url - Valid https://wa.me/ URL
     * @returns {boolean} Success status
     */
    openWhatsApp(url) {
      if (!url || typeof url !== 'string' || !url.startsWith('https://wa.me/')) {
        return false;
      }

      try {
        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (window.innerWidth <= 768);
        if (isMobile) {
          // On mobile, window.location.href seamlessly opens the WhatsApp native app without popup blockers
          window.location.href = url;
        } else {
          // On desktop, open in a new tab; fallback to location.href if popup blocked
          // 'noopener' in the features makes window.open return null even on success, so cut the link by hand.
          const newTab = window.open('', '_blank');
          if (!newTab || newTab.closed) {
            window.location.href = url;
          } else {
            newTab.opener = null;
            newTab.location.href = url;
          }
        }
        return true;
      } catch (err) {
        console.error('Failed to open WhatsApp:', err);
        try {
          window.location.href = url;
          return true;
        } catch (_) {
          return false;
        }
      }
    },

    /**
     * Copies text to clipboard with modern API and reliable legacy fallback.
     */
    async copyToClipboard(text) {
      if (!text) return false;
      const normalized = String(text).normalize('NFC');
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(normalized);
          return true;
        }
      } catch (_) {}

      try {
        const textarea = document.createElement('textarea');
        textarea.value = normalized;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '-9999px';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const successful = document.execCommand('copy');
        textarea.remove();
        return successful;
      } catch (_) {
        return false;
      }
    }
  };

  /**
   * MOX STORE — Orders & Receipts Storage Registry
   * Uses modern browser IndexedDB with transparent fallback to localStorage.
   */
  const MoxOrderStore = {
    DB_NAME: 'mox_orders_db',
    DB_VERSION: 1,
    STORE_NAME: 'orders',
    FALLBACK_KEY: 'mox_orders_history',

    _getDB() {
      if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
      return new Promise(resolve => {
        try {
          const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);
          request.onupgradeneeded = event => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(this.STORE_NAME)) {
              const store = db.createObjectStore(this.STORE_NAME, { keyPath: 'id' });
              store.createIndex('timestamp', 'timestamp', { unique: false });
            }
          };
          request.onsuccess = () => { const db = request.result; this._migrateLegacy(db).finally(() => resolve(db)); };
          request.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    },

    // Copy orders saved before the MOX rename (keno_orders_db) once, then remove the old database.
    _migrateLegacy(db) {
      const LEGACY = 'keno_orders_db', FLAG = 'mox_orders_db_migrated';
      try { if (localStorage.getItem(FLAG)) return Promise.resolve(); } catch (_) { return Promise.resolve(); }
      const done = () => { try { localStorage.setItem(FLAG, '1'); } catch (_) {} };
      const known = indexedDB.databases ? indexedDB.databases().then(list => list.some(d => d.name === LEGACY)).catch(() => false) : Promise.resolve(false);
      return known.then(exists => new Promise(resolve => {
        if (!exists) { done(); resolve(); return; }
        const req = indexedDB.open(LEGACY);
        req.onerror = () => resolve();
        req.onsuccess = () => {
          const old = req.result;
          if (!old.objectStoreNames.contains(this.STORE_NAME)) { old.close(); done(); resolve(); return; }
          const getAll = old.transaction(this.STORE_NAME, 'readonly').objectStore(this.STORE_NAME).getAll();
          getAll.onerror = () => { old.close(); resolve(); };
          getAll.onsuccess = () => {
            const rows = getAll.result || [];
            old.close();
            const tx = db.transaction(this.STORE_NAME, 'readwrite'), store = tx.objectStore(this.STORE_NAME);
            rows.forEach(row => { if (row && row.id) store.put(row); });
            tx.oncomplete = () => { done(); try { indexedDB.deleteDatabase(LEGACY); } catch (_) {} resolve(); };
            tx.onerror = tx.onabort = () => resolve();
          };
        };
      })).catch(() => {});
    },

    async saveOrder(order) {
      if (!order || !order.id) return false;
      const db = await this._getDB();
      if (db) {
        return new Promise(resolve => {
          try {
            const tx = db.transaction(this.STORE_NAME, 'readwrite');
            const store = tx.objectStore(this.STORE_NAME);
            store.put(order);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(this._saveFallback(order));
          } catch (_) {
            resolve(this._saveFallback(order));
          }
        });
      }
      return this._saveFallback(order);
    },

    async getOrders() {
      const db = await this._getDB();
      if (db) {
        return new Promise(resolve => {
          try {
            const tx = db.transaction(this.STORE_NAME, 'readonly');
            const store = tx.objectStore(this.STORE_NAME);
            const request = store.getAll();
            request.onsuccess = () => {
              const list = request.result || [];
              list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
              resolve(list);
            };
            request.onerror = () => resolve(this._getFallback());
          } catch (_) {
            resolve(this._getFallback());
          }
        });
      }
      return this._getFallback();
    },

    async getOrder(id) {
      const db = await this._getDB();
      if (db) {
        return new Promise(resolve => {
          try {
            const tx = db.transaction(this.STORE_NAME, 'readonly');
            const store = tx.objectStore(this.STORE_NAME);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => resolve(this._getOrderFallback(id));
          } catch (_) {
            resolve(this._getOrderFallback(id));
          }
        });
      }
      return this._getOrderFallback(id);
    },

    async updateOrderStatus(id, newStatus) {
      const order = await this.getOrder(id);
      if (!order) return false;
      order.status = newStatus;
      order.updatedAt = Date.now();
      return this.saveOrder(order);
    },

    async deleteOrder(id) {
      const db = await this._getDB();
      if (db) {
        return new Promise(resolve => {
          try {
            const tx = db.transaction(this.STORE_NAME, 'readwrite');
            const store = tx.objectStore(this.STORE_NAME);
            store.delete(id);
            tx.oncomplete = () => {
              this._deleteFallback(id);
              resolve(true);
            };
            tx.onerror = () => {
              this._deleteFallback(id);
              resolve(false);
            };
          } catch (_) {
            this._deleteFallback(id);
            resolve(true);
          }
        });
      }
      return this._deleteFallback(id);
    },

    async clearOrders() {
      const db = await this._getDB();
      if (db) {
        try {
          const tx = db.transaction(this.STORE_NAME, 'readwrite');
          tx.objectStore(this.STORE_NAME).clear();
        } catch (_) {}
      }
      try {
        localStorage.removeItem(this.FALLBACK_KEY);
      } catch (_) {}
      return true;
    },

    _saveFallback(order) {
      try {
        const list = this._getFallback();
        const idx = list.findIndex(o => o.id === order.id);
        if (idx >= 0) list[idx] = order;
        else list.unshift(order);
        const trimmed = list.slice(0, 30);
        localStorage.setItem(this.FALLBACK_KEY, JSON.stringify(trimmed));
        return true;
      } catch (_) {
        return false;
      }
    },

    _getFallback() {
      try {
        const raw = localStorage.getItem(this.FALLBACK_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    },

    _getOrderFallback(id) {
      return this._getFallback().find(o => o.id === id) || null;
    },

    _deleteFallback(id) {
      try {
        const list = this._getFallback().filter(o => o.id !== id);
        localStorage.setItem(this.FALLBACK_KEY, JSON.stringify(list));
        return true;
      } catch (_) {
        return false;
      }
    }
  };

  root.MoxOrder = MoxOrder;
  root.MoxOrderStore = MoxOrderStore;
})(typeof window !== 'undefined' ? window : this);
