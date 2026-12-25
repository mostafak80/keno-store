/**
 * MOX STORE — Firebase Cloud Adapter (Firestore & Authentication)
 * Pure Zero-Build Vanilla ES Module with Graceful Offline / Local Degradation.
 * Handles real-time order creation, Firestore listeners, Google Sign-In, and RBAC whitelist.
 */
(function (root) {
  'use strict';

  const CDN_BASE = 'https://www.gstatic.com/firebasejs/10.12.0';

  async function emailHash(email) {
    try {
      const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
      return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (_) { return ''; } // Needs HTTPS; Firestore's users list still decides below.
  }
  // Anyone can send an order, so nothing read back from the cloud is trusted to have the right shape.
  const cleanOrder = order => root.MoxOrder?.normalizeOrder ? root.MoxOrder.normalizeOrder(order) : order;

  // Some browsers refuse window.open for the Google window but still open ordinary links, so fall back to one.
  // auth-window.html hands its window back to this page, which then sends it to Google and can close it later.
  function openAuthTab(url, name) {
    const started = Date.now();
    const tab = {
      win: null,
      get closed() { return tab.win ? tab.win.closed : Date.now() - started > 8000; },
      focus() {},
      close() { tab.win?.close(); }
    };
    root.moxAuthWindow = win => { tab.win = win; win.location.replace(url); };
    const link = Object.assign(document.createElement('a'), { href: '/auth-window.html', target: name, rel: 'opener', hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    return tab;
  }
  let authTab = null;
  function allowAuthTab() {
    const nativeOpen = root.open;
    if (nativeOpen.moxAuth) return;
    root.open = function (url, name, features) {
      const popup = nativeOpen.call(root, url, name, features);
      if (popup || !String(url).includes('/__/auth/handler')) return popup;
      return (authTab = openAuthTab(url, name));
    };
    root.open.moxAuth = true;
  }

  let firebaseApp = null;
  let firebaseAuth = null;
  let firestoreDb = null;
  let authModules = null;
  let firestoreModules = null;
  let initPromise = null;

  const MoxFirebase = {
    /**
     * Retrieves embedded Firebase configuration directly from source code.
     * @returns {Object|null}
     */
    getConfig() {
      if (root.MoxConfig?.FIREBASE_CONFIG?.apiKey && root.MoxConfig.FIREBASE_CONFIG.projectId) {
        return root.MoxConfig.FIREBASE_CONFIG;
      }
      return null;
    },

    /**
     * Safely resets or reloads Firebase instance.
     */
    reload() {
      firebaseApp = null;
      firebaseAuth = null;
      firestoreDb = null;
      initPromise = null;
      return this.init();
    },

    /**
     * Checks whether valid Firebase credentials have been configured in code.
     * @returns {boolean}
     */
    isConfigured() {
      const cfg = this.getConfig();
      return Boolean(cfg && cfg.apiKey && cfg.projectId);
    },

    /**
     * Initializes Firebase App, Auth, and Firestore via modern dynamic imports.
     * If offline or unconfigured, resolves gracefully without throwing.
     */
    async init() {
      if (firebaseApp && firestoreDb) {
        return { app: firebaseApp, auth: firebaseAuth, db: firestoreDb };
      }
      if (initPromise) return initPromise;

      initPromise = (async () => {
        const config = this.getConfig();
        if (!config) {
          return null; // Graceful fallback
        }

        try {
          // Dynamic ESM imports from official Google CDN
          const [appMod, authMod, fsMod] = await Promise.all([
            import(`${CDN_BASE}/firebase-app.js`),
            import(`${CDN_BASE}/firebase-auth.js`),
            import(`${CDN_BASE}/firebase-firestore.js`)
          ]);

          authModules = authMod;
          firestoreModules = fsMod;

          // Initialize or get existing app
          firebaseApp = appMod.getApps().length > 0
            ? appMod.getApp()
            : appMod.initializeApp(config);

          firebaseAuth = authMod.getAuth(firebaseApp);
          firestoreDb = fsMod.getFirestore(firebaseApp);

          console.info('MOX STORE: Firebase successfully connected.');
          return { app: firebaseApp, auth: firebaseAuth, db: firestoreDb };
        } catch (err) {
          console.warn('MOX STORE: Firebase initialization skipped or failed, falling back to local storage:', err.message);
          return null;
        }
      })();

      return initPromise;
    },

    /**
     * Signs in admin user with Google Sign-In popup.
     * @returns {Promise<{ user: Object, email: string, displayName: string, photoURL: string }>}
     */
    async signInWithGoogle() {
      const fb = await this.init();
      if (!fb || !authModules) {
        throw new Error('خدمة Firebase غير مفعلة حالياً. يرجى مراجعة إعدادات FIREBASE_CONFIG في الكود البرمجي.');
      }

      const provider = new authModules.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      authTab = null;
      allowAuthTab();
      try {
        const result = await authModules.signInWithPopup(fb.auth, provider);
        const user = result.user;
        return {
          uid: user.uid,
          email: (user.email || '').toLowerCase().trim(),
          displayName: user.displayName || user.email,
          photoURL: user.photoURL || '',
          idToken: await user.getIdToken()
        };
      } catch (err) {
        const closed = err.code === 'auth/popup-closed-by-user';
        if (closed && (!authTab || authTab.win)) {
          throw new Error('تم إلغاء تسجيل الدخول من قبل المستخدم.');
        } else if (closed || err.code === 'auth/popup-blocked') {
          throw new Error('المتصفح منع نافذة Google. من الأيقونة اللي جنب عنوان الموقع افتح إعدادات الموقع، واسمح بـ Pop-ups and redirects (النوافذ المنبثقة)، وبعدها جرّب تاني.');
        } else if (err.code === 'auth/unauthorized-domain') {
          throw new Error('هذا النطاق غير مصرح به في Firebase Console. أضف النطاق في Authorized Domains.');
        }
        throw new Error(`تعذّر تسجيل الدخول باستخدام Google: ${err.message}`);
      } finally {
        authTab?.close();
      }
    },

    /**
     * Signs out the current Firebase user.
     */
    async signOut() {
      try {
        if (firebaseAuth && authModules) {
          await authModules.signOut(firebaseAuth);
        }
      } catch (_) {}
    },

    /**
     * Gets current authenticated Firebase user.
     */
    getCurrentUser() {
      return firebaseAuth ? firebaseAuth.currentUser : null;
    },

    /**
     * Subscribes to Firebase Auth state changes.
     * @param {Function} callback (user) => void
     * @returns {Promise<Function>} Unsubscribe function
     */
    async onAuthStateChanged(callback) {
      const fb = await this.init();
      if (!fb || !authModules) {
        if (typeof callback === 'function') callback(null);
        return () => {};
      }
      return authModules.onAuthStateChanged(fb.auth, callback);
    },

    /**
     * Checks if an email is authorized in the admin whitelist.
     * Queries the Firestore 'users' collection or the built-in list in MoxConfig.
     * Roles supported: OWNER, EDITOR, VIEWER.
     * @param {string} email
     * @returns {Promise<{ authorized: boolean, role: 'OWNER'|'EDITOR'|'VIEWER', info?: Object }>}
     */
    async checkAdminAuthorization(email) {
      const normalized = String(email || '').toLowerCase().trim();
      if (!normalized) return { authorized: false, role: 'VIEWER' };

      // 1. Fast check against the built-in list (hashed emails, see js/config.js)
      const adminData = (root.MoxConfig?.ADMIN_EMAILS || []).includes(normalized)
        ? { role: 'OWNER' } : root.MoxConfig?.ADMIN_EMAIL_HASHES?.[await emailHash(normalized)];
      if (adminData) {
        const rawRole = String(adminData.role || 'VIEWER').toUpperCase();
        return {
          authorized: true,
          role: ['OWNER', 'EDITOR', 'VIEWER'].includes(rawRole) ? rawRole : 'VIEWER',
          info: adminData
        };
      }

      // 2. Check Cloud Firestore 'users' collection with safe timeout for dynamic roles
      const fb = await this.init();
      if (fb && firestoreModules) {
        try {
          const docRef = firestoreModules.doc(fb.db, 'users', normalized);
          const snapPromise = firestoreModules.getDoc(docRef);
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000));
          const snap = await Promise.race([snapPromise, timeoutPromise]);
          if (snap && typeof snap.exists === 'function' && snap.exists()) {
            const data = snap.data();
            const rawRole = String(data.role || 'VIEWER').toUpperCase();
            const role = ['OWNER', 'EDITOR', 'VIEWER'].includes(rawRole) ? rawRole : 'VIEWER';
            return {
              authorized: true,
              role,
              info: data
            };
          }
        } catch (_) {}
      }

      return { authorized: false, role: 'VIEWER' };
    },

    /**
     * Creates a new order in Cloud Firestore 'orders' collection.
     * Transparently saves a backup in local IndexedDB.
     * @param {Object} orderObj
     * @returns {Promise<{ success: boolean, cloud: boolean, orderId: string }>}
     */
    async createOrder(orderObj) {
      if (!orderObj || !orderObj.id) {
        throw new Error('بيانات الطلب غير صالحة.');
      }

      // 1. Save backup to local IndexedDB
      let localSaved = false;
      try {
        if (root.MoxOrderStore) {
          localSaved = await root.MoxOrderStore.saveOrder(orderObj);
        }
      } catch (err) {
        console.warn('Local backup save failed:', err);
      }

      // 2. Save to Cloud Firestore
      const fb = await this.init();
      if (fb && firestoreModules) {
        try {
          const docRef = firestoreModules.doc(fb.db, 'orders', orderObj.id);
          const firestorePayload = {
            id: orderObj.id,
            trackingToken: orderObj.trackingToken || '',
            trackingSummary: root.MoxCare?.projection(orderObj) || null,
            reviewToken: orderObj.reviewToken || '',
            serviceIds: orderObj.serviceIds || [],
            timestamp: orderObj.timestamp || Date.now(),
            dateStr: orderObj.dateStr || new Date().toLocaleString('ar-EG'),
            type: orderObj.type || 'direct',
            items: orderObj.items || [],
            total: Number(orderObj.total) || 0,
            paymentMethod: orderObj.paymentMethod || '',
            paymentMethodId: orderObj.paymentMethodId || '',
            customerAccount: orderObj.customerAccount || '',
            customerPhone: orderObj.customerPhone || '',
            transferNumber: orderObj.transferNumber || '',
            hasReceipt: Boolean(orderObj.hasReceipt),
            receipt: orderObj.receipt ? {
              dataUrl: orderObj.receipt.dataUrl || '',
              fileName: orderObj.receipt.fileName || 'receipt.jpg',
              size: orderObj.receipt.size || 0
            } : null,
            notes: orderObj.notes || '',
            status: orderObj.status || 'pending',
            createdAt: firestoreModules.serverTimestamp ? firestoreModules.serverTimestamp() : new Date(),
            updatedAt: firestoreModules.serverTimestamp ? firestoreModules.serverTimestamp() : new Date()
          };

          if (orderObj.trackingToken && root.MoxCare) {
            const batch = firestoreModules.writeBatch(fb.db);
            batch.set(docRef, firestorePayload);
            batch.set(firestoreModules.doc(fb.db,'orderTracking',orderObj.trackingToken),root.MoxCare.projection(orderObj));
            await batch.commit();
          } else {
            await firestoreModules.setDoc(docRef, firestorePayload);
          }
          root.MoxCare?.remember({...orderObj,cloud:true});
          return { success: true, cloud: true, orderId: orderObj.id };
        } catch (err) {
          console.error('Firestore order write error:', err);
          return { success: localSaved, cloud: false, orderId: orderObj.id, error: err.message };
        }
      }

      return { success: localSaved, cloud: false, orderId: orderObj.id };
    },

    /**
     * Subscribes to real-time orders updates from Firestore,
     * or retrieves from local IndexedDB if Firebase is not connected.
     * @param {Function} onUpdate - callback(ordersArray)
     * @param {Function} onError - callback(error)
     * @returns {Function} Unsubscribe function
     */
    async subscribeOrders(onUpdate, onError) {
      const fb = await this.init();

      if (fb && firestoreModules) {
        try {
          const colRef = firestoreModules.collection(fb.db, 'orders');
          const q = firestoreModules.query(
            colRef,
            firestoreModules.orderBy('timestamp', 'desc')
          );

          const unsubscribe = firestoreModules.onSnapshot(q, snapshot => {
            const orders = [];
            snapshot.forEach(doc => {
              orders.push(cleanOrder(doc.data()));
            });
            onUpdate(orders);
          }, err => {
            console.error('Firestore snapshot listener error:', err);
            if (onError) onError(err);
          });

          return unsubscribe;
        } catch (err) {
          console.warn('Real-time query failed:', err);
          if (onError) onError(err);
          return () => {};
        }
      }
      if (this.isConfigured()) {
        if (onError) onError(new Error('السحابة غير متصلة.'));
        return () => {};
      }

      // Offline / Local Mode Fallback
      if (root.MoxOrderStore) {
        root.MoxOrderStore.getOrders().then(onUpdate);
      } else {
        onUpdate([]);
      }

      return () => {};
    },

    /**
     * Updates an order's status in Cloud Firestore and local IndexedDB.
     * @param {string} orderId 
     * @param {string} newStatus - 'pending' | 'paid' | 'processing' | 'delivered' | 'cancelled'
     * @param {string} adminEmail 
     */
    async updateOrderStatus(orderId, newStatus, adminEmail = '') {
      if (!orderId || !newStatus) return false;
      if (!['pending','paid','processing','delivered','cancelled'].includes(newStatus)) throw new Error('حالة الطلب غير صالحة.');

      // 1. Update Cloud Firestore
      const fb = await this.init();
      if (!fb && this.isConfigured()) throw new Error('السحابة غير متصلة؛ لم تُحفظ حالة الطلب.');
      if (fb && firestoreModules) {
        try {
          const docRef = firestoreModules.doc(fb.db, 'orders', orderId);
          const snap = await firestoreModules.getDoc(docRef);
          const order = snap.exists() ? snap.data() : null;
          const batch = firestoreModules.writeBatch(fb.db);
          batch.update(docRef, {
            status: newStatus,
            updatedAt: Date.now(),
            updatedBy: adminEmail || 'admin'
          });
          if (order?.trackingToken) batch.set(firestoreModules.doc(fb.db,'orderTracking',order.trackingToken),root.MoxCare.projection({...order,status:newStatus,updatedAt:Date.now()}));
          await batch.commit();
        } catch (e) {
          throw new Error('لم تُحفظ حالة الطلب في السحابة: ' + e.message);
        }
      }

      // 2. Update local IndexedDB
      if (root.MoxOrderStore) {
        try {
          const localOrder = await root.MoxOrderStore.getOrder(orderId);
          if (localOrder) {
            localOrder.status = newStatus;
            localOrder.updatedAt = Date.now();
            await root.MoxOrderStore.saveOrder(localOrder);
          }
        } catch (_) {}
      }

      return true;
    },

    /**
     * Deletes an order from Cloud Firestore and local IndexedDB.
     * @param {string} orderId 
     */
    async deleteOrder(orderId) {
      if (!orderId) return false;

      const fb = await this.init();
      if (!fb && this.isConfigured()) throw new Error('السحابة غير متصلة؛ لم يُحذف الطلب.');
      if (fb && firestoreModules) {
        try {
          const docRef = firestoreModules.doc(fb.db, 'orders', orderId);
          const snap = await firestoreModules.getDoc(docRef);
          const batch = firestoreModules.writeBatch(fb.db);
          batch.delete(docRef);
          if (snap.exists() && snap.data().trackingToken) batch.delete(firestoreModules.doc(fb.db,'orderTracking',snap.data().trackingToken));
          await batch.commit();
        } catch (e) {
          throw new Error('لم يُحذف الطلب من السحابة: ' + e.message);
        }
      }

      if (root.MoxOrderStore) {
        await root.MoxOrderStore.deleteOrder(orderId);
      }

      return true;
    },

    /**
     * Computes dashboard KPI metrics from an orders list.
     * @param {Array<Object>} orders 
     */
    computeKPIs(orders = []) {
      const list = Array.isArray(orders) ? orders : [];
      let pendingCount = 0;
      let deliveredCount = 0;
      let totalRevenue = 0;
      const serviceCounts = Object.create(null);

      list.forEach(o => {
        const st = String(o.status || 'pending').toLowerCase();
        if (st === 'pending') pendingCount++;
        if (st === 'delivered') deliveredCount++;
        if (['paid', 'processing', 'delivered'].includes(st)) {
          const total = Number(o.total);
          if (Number.isFinite(total) && total >= 0 && total <= 10000000) totalRevenue += total;
        }

        // Count services
        if (Array.isArray(o.items)) {
          o.items.forEach(it => {
            const name = it.serviceName || 'خدمة مخصصة';
            serviceCounts[name] = (serviceCounts[name] || 0) + Math.max(1, Math.min(99, Number(it.quantity) || 1));
          });
        } else if (o.serviceName) {
          serviceCounts[o.serviceName] = (serviceCounts[o.serviceName] || 0) + 1;
        }
      });

      // Find most popular service
      let popularService = '—';
      let maxCount = 0;
      for (const [srv, count] of Object.entries(serviceCounts)) {
        if (count > maxCount) {
          maxCount = count;
          popularService = srv;
        }
      }

      return {
        totalOrders: list.length,
        pendingOrders: pendingCount,
        deliveredOrders: deliveredCount,
        totalRevenue,
        popularService: popularService !== '—' ? `${popularService} (${maxCount})` : '—'
      };
    }
  };

  root.MoxFirebase = MoxFirebase;

  async function cloud() {
    const fb = await MoxFirebase.init();
    if (!fb || !firestoreModules) throw new Error('الاتصال بالسحابة غير متاح؛ لم يتم حفظ التغيير.');
    return fb;
  }
  MoxFirebase.getTracking = async function(token) {
    if (!/^[a-f0-9]{48}$/.test(token || '')) throw new Error('رابط المتابعة غير صالح.');
    const fb=await cloud(),snap=await firestoreModules.getDoc(firestoreModules.doc(fb.db,'orderTracking',token));
    return snap.exists()?snap.data():null;
  };
  MoxFirebase.subscribeTracking = async function(token,onUpdate,onError) {
    if (!/^[a-f0-9]{48}$/.test(token || '')) throw new Error('رابط المتابعة غير صالح.');
    const fb=await cloud();
    return firestoreModules.onSnapshot(firestoreModules.doc(fb.db,'orderTracking',token),snap=>onUpdate(snap.exists()?snap.data():null),onError);
  };
  MoxFirebase.saveTrackingSchedule = async function(id,expectedAt) {
    if (!Number.isFinite(expectedAt) || expectedAt<0) throw new Error('موعد غير صالح.');
    const fb=await cloud(),m=firestoreModules,ref=m.doc(fb.db,'orders',id),snap=await m.getDoc(ref);
    if(!snap.exists())throw new Error('الطلب غير موجود.');
    const order=snap.data(),trackingToken=order.trackingToken || root.MoxReviews.newToken(),updatedAt=Date.now();
    const summary=root.MoxCare.projection({...order,expectedAt,updatedAt}),batch=m.writeBatch(fb.db);
    batch.update(ref,{trackingToken,expectedAt,updatedAt,trackingSummary:summary});
    batch.set(m.doc(fb.db,'orderTracking',trackingToken),summary);await batch.commit();
    return {...order,trackingToken,expectedAt,updatedAt};
  };
  MoxFirebase.createCareRequest = async function(record) {
    if(!/^[a-f0-9]{48}$/.test(record?.id||'') || record.consent!==true || !root.MoxOrder.isValidWhatsAppNumber(record.phone))throw new Error('راجع رقم التواصل والموافقة.');
    const fb=await cloud();await firestoreModules.setDoc(firestoreModules.doc(fb.db,'careRequests',record.id),{...record,createdAt:firestoreModules.serverTimestamp()});
  };
  MoxFirebase.cancelCareRequest = async function(id) {
    if(!/^[a-f0-9]{48}$/.test(id||''))throw new Error('معرّف غير صالح.');
    const fb=await cloud();await firestoreModules.updateDoc(firestoreModules.doc(fb.db,'careRequests',id),{status:'cancelled'});
  };
  MoxFirebase.closeCareRequest = async function(id) {
    const fb=await cloud();await firestoreModules.updateDoc(firestoreModules.doc(fb.db,'careRequests',id),{status:'done'});
  };
  MoxFirebase.getCareRequest = async function(id) {
    if(!/^[a-f0-9]{48}$/.test(id||''))throw new Error('معرّف غير صالح.');
    const fb=await cloud(),snap=await firestoreModules.getDoc(firestoreModules.doc(fb.db,'careRequests',id));
    return snap.exists()?snap.data():null;
  };
  MoxFirebase.recordCareEvent = async function(event) {
    const fb=await cloud();await firestoreModules.setDoc(firestoreModules.doc(fb.db,'careEvents',event.id),{...event,createdAt:firestoreModules.serverTimestamp()});
  };
  MoxFirebase.getCareDashboard = async function() {
    const fb=await cloud(),m=firestoreModules,since=Date.now()-30*86400000;
    const load=async (collection,limit)=>{const snap=await m.getDocs(m.query(m.collection(fb.db,collection),m.orderBy('timestamp','desc'),m.limit(limit)));return snap.docs.map(d=>({...d.data(),id:d.id}));};
    const [events,requests,orders]=await Promise.all([load('careEvents',1000),load('careRequests',200),load('orders',500)]);
    return {events:events.filter(e=>e.timestamp>=since),requests,orders:orders.map(cleanOrder).filter(o=>o.timestamp>=since)};
  };
  MoxFirebase.getOrder = async function(id) {
    const fb = await cloud();
    const snap = await firestoreModules.getDoc(firestoreModules.doc(fb.db,'orders',id));
    return snap.exists() ? cleanOrder(snap.data()) : null;
  };
  MoxFirebase.getOrders = async function() {
    const fb = await cloud();
    const snap = await firestoreModules.getDocs(firestoreModules.query(firestoreModules.collection(fb.db,'orders'),firestoreModules.orderBy('timestamp','desc')));
    return snap.docs.map(d=>cleanOrder(d.data()));
  };
  MoxFirebase.submitReview = async function(review) {
    const clean = {orderId:review?.orderId,token:review?.token,serviceId:review?.serviceId,
      name:String(review?.name||'').trim(),rating:review?.rating,comment:String(review?.comment||'').trim()};
    if (!/^(?:MOX|KENO)-[A-Z0-9-]{1,60}$/.test(clean.orderId||'') || !/^[a-f0-9]{48}$/.test(clean.token||'') ||
        typeof clean.serviceId !== 'string' || !clean.serviceId || clean.serviceId.length > 80 || clean.serviceId.includes('/') ||
        !clean.name || clean.name.length > 80 || !clean.comment || clean.comment.length > 1500 ||
        !Number.isInteger(clean.rating) || clean.rating < 1 || clean.rating > 5) throw new Error('راجع بيانات الطلب والاسم والتعليق وعدد النجوم.');
    if (root.navigator?.onLine === false) throw Object.assign(new Error('اتصال الإنترنت غير متاح.'), {code:'unavailable'});
    const fb = await cloud(), id = clean.orderId + '--' + clean.serviceId;
    await firestoreModules.setDoc(firestoreModules.doc(fb.db,'reviewSubmissions',id), {...clean, createdAt:firestoreModules.serverTimestamp()});
  };
  MoxFirebase.listReviews = async function() {
    const fb = await cloud();
    const q = firestoreModules.query(firestoreModules.collection(fb.db,'reviews'),firestoreModules.orderBy('timestamp','desc'),firestoreModules.limit(100));
    const snap = await firestoreModules.getDocs(q);
    return snap.docs.map(d=>({id:d.id,...d.data()}));
  };
  MoxFirebase.listReviewSubmissions = async function() {
    const fb = await cloud();
    const q = firestoreModules.query(firestoreModules.collection(fb.db,'reviewSubmissions'),firestoreModules.orderBy('createdAt','desc'),firestoreModules.limit(100));
    const snap = await firestoreModules.getDocs(q);
    return snap.docs.map(d=>({id:d.id,...d.data(),timestamp:d.data().createdAt?.toMillis?.()})).filter(r=>Number.isFinite(r.timestamp));
  };
  MoxFirebase.moderateReview = async function(id, publish) {
    const fb = await cloud(), m = firestoreModules;
    const target = m.doc(fb.db,'reviews',id);
    if (!publish) { await m.deleteDoc(target); return; }
    const snap = await m.getDoc(m.doc(fb.db,'reviewSubmissions',id));
    if (!snap.exists()) throw new Error('التعليق غير موجود.');
    const r = snap.data();
    await m.setDoc(target,{name:r.name,comment:r.comment,rating:r.rating,serviceId:r.serviceId,timestamp:r.createdAt.toMillis()});
  };
  MoxFirebase.reviewInvite = async function(id, legacyServiceId = '') {
    const order = await this.getOrder(id);
    if (!order || order.status !== 'delivered') throw new Error('يلزم طلب موجود تم تسليمه.');
    if (!order.serviceIds?.length && !legacyServiceId) throw new Error('راجع تفاصيل الطلب القديم ثم اختر الخدمة المشتراة لربطها به.');
    if (!order.reviewToken || !order.serviceIds?.length) {
      order.reviewToken = order.reviewToken || root.MoxReviews.newToken();
      order.serviceIds = order.serviceIds?.length ? order.serviceIds : [legacyServiceId];
      const fb = await cloud();
      await firestoreModules.updateDoc(firestoreModules.doc(fb.db,'orders',id),{reviewToken:order.reviewToken,serviceIds:order.serviceIds});
    }
    return order;
  };

  // ========================================================================
  // Catalog Publishing & Live Hydration (Production Publishing Workflow)
  // ========================================================================

  /**
   * Publishes the full catalog data to Firestore doc `settings/catalog`
   * so that visitors see updates instantly without waiting for a deployment.
   * Only authorized admins (OWNER role) can call this successfully due to Firestore rules.
   * @param {Object} catalogData - The full catalog object (services, settings, paymentMethods, etc.)
   * @returns {Promise<{ success: boolean, timestamp: string }>}
   */
  MoxFirebase.publishCatalog = async function (catalogData) {
    const fb = await this.init();
    if (!fb || !firestoreModules) {
      throw new Error('Firebase غير متصل. تعذر نشر الكتالوج.');
    }

    try {
      const docRef = firestoreModules.doc(fb.db, 'settings', 'catalog');
      const payload = {
        data: JSON.parse(JSON.stringify(catalogData)),
        publishedAt: firestoreModules.serverTimestamp ? firestoreModules.serverTimestamp() : new Date(),
        publishedBy: firebaseAuth?.currentUser?.email || 'unknown'
      };
      await firestoreModules.setDoc(docRef, payload);
      return { success: true, timestamp: new Date().toISOString() };
    } catch (err) {
      console.error('Firestore catalog publish error:', err);
      throw new Error('تعذر نشر الكتالوج على Firebase: ' + err.message);
    }
  };

  /**
   * Fetches the latest published catalog from Firestore doc `settings/catalog`.
   * Used by the storefront to hydrate live data on page load.
   * @returns {Promise<Object|null>} The catalog data object, or null if not found.
   */
  MoxFirebase.fetchLiveCatalog = async function () {
    const fb = await this.init();
    if (!fb || !firestoreModules) return null;

    try {
      const docRef = firestoreModules.doc(fb.db, 'settings', 'catalog');
      const snap = await firestoreModules.getDoc(docRef);
      if (snap.exists()) {
        const record = snap.data();
        return record.data || null;
      }
      return null;
    } catch (err) {
      console.warn('Could not fetch live catalog from Firestore:', err);
      return null;
    }
  };

  /**
   * Gets the current authenticated user's Firebase ID token.
   * This token is sent to the Vercel serverless API to prove admin identity.
   * @returns {Promise<string|null>}
   */
  MoxFirebase.getIdToken = async function () {
    try {
      const user = firebaseAuth?.currentUser;
      if (!user) return null;
      return await user.getIdToken(true);
    } catch (_) {
      return null;
    }
  };

  /**
   * Saves design settings to Firestore doc `settings/design`.
   * @param {Object} settings - Design settings object from MoxDesign
   * @returns {Promise<boolean>}
   */
  MoxFirebase.saveDesignSettings = async function (settings, scope = 'general') {
    const fb = await this.init();
    if (!fb || !firestoreModules) return false;
    try {
      const docRef = firestoreModules.doc(fb.db, 'settings', scope === 'mobile' ? 'design-mobile' : 'design-general');
      await firestoreModules.setDoc(docRef, {
        data: settings,
        updatedAt: firestoreModules.serverTimestamp ? firestoreModules.serverTimestamp() : new Date()
      });
      return true;
    } catch (err) {
      console.warn('Design settings save error:', err);
      return false;
    }
  };

  /**
   * Loads design settings from Firestore doc `settings/design`.
   * @returns {Promise<Object|null>}
   */
  MoxFirebase.loadDesignSettings = async function (scope = 'general') {
    const fb = await this.init();
    if (!fb || !firestoreModules) return null;
    try {
      const docRef = firestoreModules.doc(fb.db, 'settings', scope === 'mobile' ? 'design-mobile' : 'design-general');
      const snap = await firestoreModules.getDoc(docRef);
      if (snap.exists()) {
        return snap.data().data || null;
      }
      // Read legacy settings without overwriting the other design panel.
      const legacy = await firestoreModules.getDoc(firestoreModules.doc(fb.db, 'settings', 'design'));
      const data = legacy.exists() ? legacy.data().data : null;
      if (scope === 'mobile') return data?.mobileDesign || null;
      if (!data) return null;
      const { mobileDesign, ...general } = data;
      return Object.keys(general).length ? general : null;
    } catch (err) {
      console.warn('Design settings load error:', err);
      return null;
    }
  };

})(typeof window !== 'undefined' ? window : this);
