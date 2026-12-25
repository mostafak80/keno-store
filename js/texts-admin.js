/* ================================================================
   MOX STORE — Texts & Copywriting Admin Panel (js/texts-admin.js)
   لوحة تحكم احترافية وسهلة لإدارة وتعديل كل نصوص وكلمات الموقع
   ================================================================ */

(function(root) {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // Comprehensive Arabic metadata dictionary for known keys
  const LABELS_DICT = {
    // Basic & Header
    'skip-link-0': { label: 'نص رابط التخطي للخدمات (لإمكانية الوصول)', loc: 'أعلى الصفحة • مخفي يظهر بالتاب' },
    'copy-1-0': { label: 'اسم المتجر في الترويسة والشعار', loc: 'شريط التنقل العلوي' },
    'copy-2-0': { label: 'عنوان مربع البحث السريع', loc: 'شريط التنقل العلوي' },
    'copy-6-0': { label: 'تسمية زر سلة الطلبات', loc: 'شريط التنقل العلوي' },
    'copy-9-0': { label: 'نص زر «تواصل سريع»', loc: 'شريط التنقل العلوي' },
    'copy-11-0': { label: 'رابط القائمة: كل الخدمات', loc: 'القائمة الرئيسية' },
    'copy-12-0': { label: 'رابط القائمة: الأقسام', loc: 'القائمة الرئيسية' },
    'copy-13-0': { label: 'رابط القائمة: مختارات MOX', loc: 'القائمة الرئيسية' },
    'copy-14-0': { label: 'رابط القائمة: طرق الدفع', loc: 'القائمة الرئيسية' },
    'copy-15-0': { label: 'رابط القائمة: إزاي تطلب؟', loc: 'القائمة الرئيسية' },
    'copy-16-0': { label: 'رابط القائمة: الأسئلة الشائعة', loc: 'القائمة الرئيسية' },

    // Hero Section
    'copy-19-0': { label: 'العنوان الرئيسي للهيرو (السطر 1)', loc: 'واجهة المتجر • H1' },
    'copy-19-1': { label: 'العنوان الرئيسي للهيرو (السطر 2)', loc: 'واجهة المتجر • H1' },
    'copy-19-2': { label: 'العنوان الرئيسي للهيرو (السطر 3)', loc: 'واجهة المتجر • H1' },
    'copy-20-0': { label: 'العنوان الفرعي الملون في الهيرو', loc: 'واجهة المتجر • H1 Span' },
    'copy-22-0': { label: 'فقرة الوصف والترحيب الرئيسية', loc: 'واجهة المتجر • وصف الهيرو' },
    'copy-23-0': { label: 'نص زر «اكتشف الخدمات»', loc: 'أزرار الهيرو' },
    'copy-24-0': { label: 'نص زر «تصفح الخدمات»', loc: 'أزرار الهيرو' },
    'copy-25-0': { label: 'نص زر «إزاي أطلب؟»', loc: 'أزرار الهيرو' },
    'copy-26-0': { label: 'نص زر «طلب خاص»', loc: 'أزرار الهيرو' },
    'copy-27-0': { label: 'نص كلمات البحث المقترحة', loc: 'أزرار البحث السريع' },
    'copy-31-0': { label: 'شارة ميزة الهيرو: دفع محلي', loc: 'أسفل واجهة الهيرو' },
    'copy-32-0': { label: 'شارة ميزة الهيرو: متابعة واتساب', loc: 'أسفل واجهة الهيرو' },
    'copy-33-0': { label: 'شارة العرض البارز: MOX SELECT', loc: 'كارت الهيرو البارز' },
    'copy-34-0': { label: 'عنوان كارت الهيرو الترويجي', loc: 'كارت الهيرو البارز' },
    'copy-35-0': { label: 'بادج كارت الهيرو (الأكثر طلباً)', loc: 'كارت الهيرو البارز' },
    'copy-37-0': { label: 'عنوان العرض الإنجليزي (سطر 1)', loc: 'كارت الهيرو البارز' },
    'copy-38-0': { label: 'عنوان العرض الإنجليزي (سطر 2)', loc: 'كارت الهيرو البارز' },
    'copy-39-0': { label: 'وصف كارت العرض البارز', loc: 'كارت الهيرو البارز' },
    'copy-40-0': { label: 'كمية/عرض كارت العرض البارز', loc: 'كارت الهيرو البارز' },

    // Collections & Picks
    'copy-49-0': { label: 'شارة قسم الأقسام السريعة (Eyebrow)', loc: 'قسم التصنيفات' },
    'copy-50-0': { label: 'عنوان قسم تصفح الأقسام', loc: 'قسم التصنيفات • H2' },
    'copy-52-0': { label: 'شارة قسم مختارات MOX (Eyebrow)', loc: 'قسم مختارات MOX' },
    'copy-53-0': { label: 'عنوان قسم مختارات MOX', loc: 'قسم مختارات MOX • H2' },

    // Trust & Guarantees
    'copy-56-0': { label: 'عنوان قسم شارات الضمان والأمان', loc: 'قسم الضمان' },

    // Catalog & Search
    'copy-58-0': { label: 'عنوان قسم الكتالوج والخدمات', loc: 'الكتالوج الرئيسي • H2' },
    'copy-60-0': { label: 'وصف قسم الكتالوج وتصفح العروض', loc: 'الكتالوج الرئيسي' },
    'copy-62-0': { label: 'عنوان فلتر الأقسام', loc: 'شريط أدوات الكتالوج' },
    'copy-64-0': { label: 'عنوان خيارات الترتيب والفرز', loc: 'شريط أدوات الكتالوج' },
    'copy-65-0': { label: 'عنوان حالة عرض النتائج', loc: 'الكتالوج الرئيسي' },
    'copy-67-0': { label: 'عنوان رسالة «لم يتم العثور على نتائج»', loc: 'حالة البحث الفارغة' },
    'copy-68-0': { label: 'شرح رسالة عدم وجود نتائج للبحث', loc: 'حالة البحث الفارغة' },
    'copy-70-0': { label: 'زر إعادة تعيين البحث والفلاتر', loc: 'حالة البحث الفارغة' },
    'copy-71-0': { label: 'عنوان بانر «خدمتك مش في القائمة؟»', loc: 'بانر الخدمة المخصصة' },
    'copy-72-0': { label: 'شرح بانر الطلب المخصص والتواصل', loc: 'بانر الخدمة المخصصة' },
    'copy-73-0': { label: 'زر طلب خدمة مخصصة عبر واتساب', loc: 'بانر الخدمة المخصصة' },

    // Payment Section
    'copy-75-0': { label: 'شارة قسم طرق الدفع (Eyebrow)', loc: 'قسم طرق الدفع' },
    'copy-76-0': { label: 'عنوان قسم وسائل الدفع المتاحة', loc: 'قسم طرق الدفع • H2' },
    'copy-78-0': { label: 'فقرة وصف وسائل الدفع وسرعة التأكيد', loc: 'قسم طرق الدفع' },

    // How to Order
    'copy-80-0': { label: 'شارة قسم إزاي تطلب (Eyebrow)', loc: 'قسم خطوات الطلب' },
    'copy-81-0': { label: 'عنوان قسم تنفيذ الطلب في ٣ خطوات', loc: 'قسم خطوات الطلب • H2' },
    'copy-83-0': { label: 'وصف قسم خطوات تنفيذ الطلب', loc: 'قسم خطوات الطلب' },
    'copy-84-0': { label: 'عنوان الخطوة 1: اختيار الخدمة', loc: 'خطوة 1' },
    'copy-85-0': { label: 'شرح وتفاصيل الخطوة 1', loc: 'خطوة 1' },
    'copy-87-0': { label: 'عنوان الخطوة 2: الدفع والتحويل', loc: 'خطوة 2' },
    'copy-88-0': { label: 'شرح وتفاصيل الخطوة 2', loc: 'خطوة 2' },
    'copy-90-0': { label: 'عنوان الخطوة 3: استلام الطلب', loc: 'خطوة 3' },
    'copy-91-0': { label: 'شرح وتفاصيل الخطوة 3', loc: 'خطوة 3' },

    // Testimonials & FAQ
    'copy-92-0': { label: 'شارة قسم تقييمات العملاء (Eyebrow)', loc: 'قسم آراء العملاء' },
    'copy-93-0': { label: 'عنوان قسم آراء وتجارب العملاء', loc: 'قسم آراء العملاء • H2' },
    'copy-95-0': { label: 'وصف قسم تقييمات ومراجعات العملاء', loc: 'قسم آراء العملاء' },
    'copy-96-0': { label: 'شارة قسم الأسئلة الشائعة (Eyebrow)', loc: 'قسم الأسئلة الشائعة' },
    'copy-97-0': { label: 'عنوان قسم الأسئلة الشائعة والدعم', loc: 'قسم الأسئلة الشائعة • H2' },
    'copy-99-0': { label: 'وصف قسم الأسئلة الشائعة وإجاباتها', loc: 'قسم الأسئلة الشائعة' },

    // Cart Drawer & Checkout
    'cart-title-0': { label: 'عنوان نافذة سلة المشتريات والطلب', loc: 'سلة الطلبات' },
    'cart-empty-title-0': { label: 'عنوان تنبيه السلة الفارغة', loc: 'سلة الطلبات' },
    'cart-empty-desc-0': { label: 'نص إرشاد السلة الفارغة', loc: 'سلة الطلبات' },
    'cart-s1-title-0': { label: 'عنوان خطوة السلة 1: مراجعة العروض', loc: 'سلة الطلبات' },
    'cart-s2-title-0': { label: 'عنوان خطوة السلة 2: بيانات العميل', loc: 'سلة الطلبات' },
    'cart-s3-title-0': { label: 'عنوان خطوة السلة 3: طريقة الدفع', loc: 'سلة الطلبات' },
    'cart-s4-title-0': { label: 'عنوان خطوة السلة 4: إرفاق الإيصال', loc: 'سلة الطلبات' },

    // Service Dialog Popup
    'dialog-title-0': { label: 'عنوان نافذة تفاصيل العرض والطلب', loc: 'نافذة الخدمة Popup' },
    'dialog-features-title-0': { label: 'عنوان قسم مميزات العرض', loc: 'نافذة الخدمة Popup' },
    'dialog-order-title-0': { label: 'عنوان قسم إتمام الطلب السريع', loc: 'نافذة الخدمة Popup' },

    // Footer
    'footer-tagline-0': { label: 'نبذة المتجر التعريفية في الفوتر', loc: 'تذييل الموقع • الفوتر' },
    'footer-links-title-0': { label: 'عنوان قائمة الروابط السريعة', loc: 'تذييل الموقع • الفوتر' },
    'footer-hours-title-0': { label: 'عنوان مواعيد العمل والدعم', loc: 'تذييل الموقع • الفوتر' },
    'footer-copyright-0': { label: 'نص حقوق النشر والملكية', loc: 'أسفل الفوتر' }
  };

  // Section categories definitions
  const CATEGORIES = [
    { id: 'all', label: 'الكل' },
    { id: 'basic', label: 'البيانات الأساسية' },
    { id: 'header', label: 'أعلى الموقع' },
    { id: 'hero', label: 'أول الصفحة' },
    { id: 'collections', label: 'الأقسام والمختارات' },
    { id: 'catalog', label: 'الخدمات والبحث' },
    { id: 'how', label: 'خطوات الطلب' },
    { id: 'payments', label: 'طرق الدفع' },
    { id: 'cart', label: 'السلة' },
    { id: 'dialog', label: 'صفحة الخدمة' },
    { id: 'testimonials', label: 'تقييمات العملاء' },
    { id: 'faq', label: 'الأسئلة الشائعة' },
    { id: 'nav', label: 'قائمة الموبايل' },
    { id: 'footer', label: 'آخر الصفحة' },
    { id: 'misc', label: 'كلام تاني' },
  ];

  let currentCategory = 'all';
  let searchQuery = '';

  /**
   * Smartly determine friendly Arabic label and location for any copy item
   */
  function getItemMeta(item) {
    if (LABELS_DICT[item.key]) {
      return LABELS_DICT[item.key];
    }

    const secName = {
      header: 'الهيدر والشريط العلوي',
      hero: 'واجهة الهيرو الرئيسية',
      collections: 'قسم الأقسام والتصنيفات',
      catalog: 'كتالوج الخدمات والبحث',
      payments: 'قسم وسائل الدفع',
      how: 'قسم خطوات الطلب',
      testimonials: 'قسم آراء العملاء',
      faq: 'قسم الأسئلة الشائعة',
      cart: 'سلة الطلبات والشراء',
      dialog: 'نافذة تفاصيل الخدمة',
      nav: 'شريط التنقل والموبايل',
      footer: 'فوتر وتذييل الموقع',
      misc: 'عناصر الموقع'
    }[item.section] || 'عنصر في الموقع';

    let tag = item.node?.parentElement?.tagName?.toLowerCase() || '';
    let tagDesc = 'نص';
    if (tag.startsWith('h')) tagDesc = 'عنوان ' + tag.toUpperCase();
    else if (tag === 'button') tagDesc = 'نص زر';
    else if (tag === 'a') tagDesc = 'نص رابط';
    else if (tag === 'label') tagDesc = 'تسمية حقل';
    else if (tag === 'p') tagDesc = 'فقرة توضيحية';
    else if (tag === 'span') tagDesc = 'عبارة نصية';

    const snippet = item.original.trim().slice(0, 35);
    return {
      label: `${tagDesc}: "${snippet}${item.original.length > 35 ? '...' : ''}"`,
      loc: `يظهر في: ${secName}`
    };
  }

  /**
   * Main initialization function called when admin opens or tab is shown
   */
  function initTextsAdminPanel() {
    const panel = $('adminTexts');
    if (!panel) return;

    renderPanelStructure();
    populateCards();
  }

  /**
   * Render structural shell of the Texts Admin Panel
   */
  function renderPanelStructure() {
    const panel = $('adminTexts');
    if (!panel || panel.dataset.structured === 'true') return;

    panel.dataset.structured = 'true';
    panel.innerHTML = `
      <div class="texts-admin-wrapper">
        <div class="admin-toolbar">
          <label class="search-field">
            <i data-icon="search"></i>
            <input type="search" id="textsLiveSearchInput" placeholder="اكتب أي كلمة من الموقع عشان تلاقيها..." autocomplete="off" aria-label="بحث في نصوص الموقع">
          </label>
          <div class="button-row">
            <button type="button" class="admin-btn" id="textsResetAllBtn"><i data-icon="rotate-ccw"></i><span>رجّع الكلام الأصلي</span></button>
            <button type="button" class="admin-btn admin-btn-primary" id="textsSaveAllBtn"><i data-icon="save"></i><span>حفظ في المسودة</span></button>
          </div>
        </div>

        <p id="textsNotificationMsg" class="admin-inline-status" role="status" hidden></p>

        <div class="texts-controls-bar">
          <!-- Category Pills -->
          <div class="texts-pills-scroll" id="textsCategoryPills">
            ${CATEGORIES.map(cat => `
              <button type="button" class="texts-pill-btn ${cat.id === 'all' ? 'active' : ''}" data-cat-id="${cat.id}">
                <span>${cat.label}</span>
                <span class="texts-pill-count" id="pillCount_${cat.id}">0</span>
              </button>
            `).join('')}
          </div>
          <p class="admin-muted" id="textsResultsCount"></p>
        </div>

        <!-- Cards List Container -->
        <div id="adminTextsCardsList" style="display:flex;flex-direction:column;gap:20px;"></div>

      </div>
    `;

    if (typeof root.hydrateIcons === 'function') {
      root.hydrateIcons(panel);
    }
    bindControls();
  }

  /**
   * Bind event listeners for search, filter pills, and action buttons
   */
  function bindControls() {
    const searchInput = $('textsLiveSearchInput');
    const pills = document.querySelectorAll('.texts-pill-btn');
    const saveBtn = $('textsSaveAllBtn');
    const resetBtn = $('textsResetAllBtn');

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value.trim().toLowerCase();
        populateCards();
      });
    }

    pills.forEach(pill => {
      pill.addEventListener('click', () => {
        pills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentCategory = pill.dataset.catId;
        populateCards();
      });
    });

    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        saveAllTexts();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        if (await root.confirmAdminAction('ترجّع كل الكلام الأصلي؟', 'كل كلمة عدّلتها في الموقع هترجع زي ما كانت في المسودة. اسم المتجر وأرقام التواصل مش هتتغير.', 'رجّع الأصلي')) {
          resetAllTexts();
        }
      });
    }
  }

  /**
   * Get draft settings
   */
  function getDraftSettings() {
    if (typeof root.getAdminDraft === 'function') {
      const draft = root.getAdminDraft();
      if (draft && draft.settings) return draft.settings;
    }
    return {};
  }

  const publishedSettings = () => root.getAdminPublished?.()?.settings || {};

  /**
   * Populate text editing cards
   */
  function populateCards() {
    const list = $('adminTextsCardsList');
    if (!list) return;

    const copyItems = (typeof root.MoxContent?.getCopyItems === 'function') ? root.MoxContent.getCopyItems() : [];
    const settings = getDraftSettings();
    const content = settings.content || {};

    // Build all editable items list
    const allItems = [];

    // 1. Store details. Their "original" is what customers see now, so restoring never brings back an old value.
    const published = publishedSettings();
    const basicFields = [
      { prop: 'storeName', label: 'اسم المتجر', loc: 'أعلى وآخر الموقع وعنوان الصفحة' },
      { prop: 'tagline', label: 'الجملة التعريفية', loc: 'آخر الصفحة ونتايج جوجل' },
      { prop: 'announcement', label: 'الشريط الإعلاني', loc: 'أول سطر في الموقع' },
      { prop: 'workingHours', label: 'مواعيد العمل', loc: 'الشريط الإعلاني وآخر الصفحة' },
      { prop: 'whatsapp', label: 'رقم واتساب للطلبات', loc: 'كل أزرار الطلب والتواصل' },
      { prop: 'paymentPhone', label: 'رقم فودافون كاش', loc: 'الدفع وصفحة الطلب' },
      { prop: 'instapay', label: 'حساب إنستاباي', loc: 'الدفع وصفحة الطلب' }
    ].map(f => ({ ...f, key: 'setting_' + f.prop, section: 'basic', val: settings[f.prop] || '', original: published[f.prop] || '' }));

    basicFields.forEach(bf => {
      allItems.push({
        isBasic: true,
        prop: bf.prop,
        key: bf.key,
        label: bf.label,
        loc: bf.loc,
        section: bf.section,
        val: bf.val,
        original: bf.original
      });
    });

    // 2. All DOM copy items
    copyItems.forEach(item => {
      const meta = getItemMeta(item);
      const val = content[item.key] ?? item.original;
      allItems.push({
        isBasic: false,
        key: item.key,
        item: item,
        label: meta.label,
        loc: meta.loc,
        section: item.section || 'misc',
        val: val,
        original: item.original
      });
    });

    // Update Counts on Category Pills
    const counts = { all: allItems.length };
    CATEGORIES.forEach(c => { if (c.id !== 'all') counts[c.id] = 0; });
    allItems.forEach(it => {
      if (counts[it.section] !== undefined) counts[it.section]++;
    });
    CATEGORIES.forEach(c => {
      const countEl = $('pillCount_' + c.id);
      if (countEl) countEl.textContent = counts[c.id] || '0';
    });

    // Filter by category and search query
    let filtered = allItems;
    if (currentCategory !== 'all') {
      filtered = filtered.filter(it => it.section === currentCategory);
    }
    if (searchQuery) {
      filtered = filtered.filter(it => {
        const textToSearch = [
          it.key,
          it.label,
          it.loc,
          it.val,
          it.original
        ].join(' ').toLowerCase();
        return textToSearch.includes(searchQuery);
      });
    }

    const resultsCount = $('textsResultsCount');
    if (resultsCount) {
      resultsCount.textContent = searchQuery
        ? `${filtered.length} نتيجة`
        : `${filtered.length} نص`;
    }

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="texts-empty-state">
          <h4 class="texts-empty-title">مفيش كلام بالبحث ده</h4>
          <p class="texts-empty-desc">جرّب كلمة تانية، أو اختار «الكل».</p>
        </div>
      `;
      return;
    }

    // Group filtered items by section for readable cards
    const grouped = {};
    filtered.forEach(it => {
      if (!grouped[it.section]) grouped[it.section] = [];
      grouped[it.section].push(it);
    });

    const chevron = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${root.MOX_ICONS?.['chevron-down'] || ''}</svg>`;
    let html = '';
    for (const [secId, items] of Object.entries(grouped)) {
      const catInfo = CATEGORIES.find(c => c.id === secId) || { label: secId };
      html += `
        <div class="texts-section-block" data-section-block="${secId}">
          <div class="texts-section-header">
            <div class="texts-section-title-wrap">
              <h4 class="texts-section-title">${esc(catInfo.label)}</h4>
            </div>
            <div class="texts-section-meta">
              <span class="texts-pill-count">${items.length}</span>
              <button type="button" class="texts-section-toggle-btn" aria-expanded="true" aria-label="افتح أو اقفل القسم">${chevron}</button>
            </div>
          </div>
          <div class="texts-cards-grid">
            ${items.map(it => renderTextCard(it)).join('')}
          </div>
        </div>
      `;
    }

    list.innerHTML = html;
    list.querySelectorAll('.texts-section-header').forEach(header => header.addEventListener('click', () => {
      const collapsed = header.parentElement.classList.toggle('collapsed');
      header.querySelector('.texts-section-toggle-btn').setAttribute('aria-expanded', String(!collapsed));
    }));
    bindCardInputs();
  }

  /**
   * Render individual card HTML
   */
  function renderTextCard(it) {
    const isModified = it.val !== it.original;
    const isMultiLine = (it.val || it.original).length > 60 || (it.val || it.original).includes('\n');
    const safeVal = esc(it.val);
    const safeOrig = esc(it.original);

    let displayLabel = esc(it.label);
    if (searchQuery) {
      const q = esc(searchQuery);
      displayLabel = displayLabel.replace(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<span class="text-highlight">$1</span>');
    }

    const attrs = `class="text-field-input" data-text-key="${it.key}" ${it.isBasic ? `data-basic-prop="${it.prop}"` : `data-content-setting="${it.key}"`} aria-label="${esc(it.label)}"`;
    return `
      <div class="text-item-card ${isModified ? 'is-modified' : ''}" id="card_${it.key}">
        <div class="text-card-top">
          <span class="text-card-label">${displayLabel}</span>
          <span class="text-card-location">${esc(it.loc)}</span>
        </div>
        ${isMultiLine ? `<textarea ${attrs} rows="3">${safeVal}</textarea>` : `<input type="text" ${attrs} value="${safeVal}">`}
        <div class="text-original-box">
          <span>${it.isBasic ? 'المنشور دلوقتي' : 'الأصلي'}: ${safeOrig || '—'}</span>
          <button type="button" class="text-reset-single-btn" data-reset-single="${it.key}">رجّعه</button>
        </div>
      </div>
    `;
  }

  /**
   * Bind event handlers on text inputs & individual reset buttons
   */
  function bindCardInputs() {
    const inputs = document.querySelectorAll('.text-field-input');
    const resetBtns = document.querySelectorAll('[data-reset-single]');
    const copyItems = (typeof root.MoxContent?.getCopyItems === 'function') ? root.MoxContent.getCopyItems() : [];
    const copyMap = new Map(copyItems.map(i => [i.key, i]));

    const originalOf = input => input.dataset.basicProp ? publishedSettings()[input.dataset.basicProp] || '' : copyMap.get(input.dataset.textKey)?.original ?? '';
    inputs.forEach(input => {
      input.addEventListener('input', () => {
        const item = copyMap.get(input.dataset.textKey);
        if (!input.dataset.basicProp && item?.node?.isConnected) item.node.textContent = input.value;
        $('card_' + input.dataset.textKey)?.classList.toggle('is-modified', input.value !== originalOf(input));
      });
      // Saved to the draft as soon as the field is left, so moving to another section loses nothing.
      input.addEventListener('change', () => saveInputs([input], true));
    });

    resetBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.resetSingle;
        const input = document.querySelector(`.text-field-input[data-text-key="${key}"]`);
        if (!input) return;

        input.value = originalOf(input);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }

  /** Writes the given fields to the draft. A text equal to the original is not stored, so later design updates reach it. */
  function saveInputs(inputs, quiet = false) {
    const draft = root.getAdminDraft?.();
    if (!draft?.settings) return false;
    const originals = new Map((root.MoxContent?.getCopyItems?.() || []).map(i => [i.key, i.original]));
    const settings = { ...draft.settings, content: { ...(draft.settings.content || {}) } };
    for (const input of inputs) {
      const { basicProp, textKey } = input.dataset;
      if (basicProp) settings[basicProp] = input.value.trim();
      else if (input.value === originals.get(textKey)) delete settings.content[textKey];
      else settings.content[textKey] = input.value;
    }
    let clean;
    try {
      clean = root.MoxCatalogParser.validate({ ...draft, settings }).settings;
    } catch (err) {
      showNotice(err.message, 'error');
      return false;
    }
    draft.settings = clean;
    // The payment number also lives in the payment methods, which are what customers copy.
    for (const input of inputs) {
      const kind = { paymentPhone: 'vodafone', instapay: 'insta' }[input.dataset.basicProp];
      const method = kind && (draft.paymentMethods || []).find(m => m.id.includes(kind));
      if (method) method.number = clean[input.dataset.basicProp];
    }
    root.saveAdminDraft?.();
    if (!quiet) root.showToast?.('الكلام اتحفظ في المسودة. انشر التعديلات عشان يظهر للعملاء.');
    return true;
  }
  const saveAllTexts = () => saveInputs(document.querySelectorAll('.text-field-input'));

  /**
   * Reset all texts to original defaults
   */
  function resetAllTexts() {
    try {
      const copyItems = (typeof root.MoxContent?.getCopyItems === 'function') ? root.MoxContent.getCopyItems() : [];
      const draft = (typeof root.getAdminDraft === 'function') ? root.getAdminDraft() : null;
      if (draft && draft.settings) {
        draft.settings.content = {};
      }

      copyItems.forEach(item => {
        if (item.node && item.node.isConnected) {
          item.node.textContent = item.original;
        }
      });

      if (typeof root.saveAdminDraft === 'function') {
        root.saveAdminDraft();
      }

      populateCards();
      root.showToast?.('الكلام الأصلي رجع في المسودة.');
    } catch (err) {
      console.error('Error resetting texts:', err);
    }
  }

  /**
   * Helper to display sleek feedback message banner
   */
  function showNotice(text, type = 'info') {
    const el = $('textsNotificationMsg');
    if (!el) return;

    el.hidden = false;
    el.classList.toggle('is-error', type === 'error');
    el.textContent = text;
    clearTimeout(showNotice.timer);
    showNotice.timer = setTimeout(() => { el.hidden = true; }, 6000);
  }

  // Export to root
  root.initTextsAdminPanel = initTextsAdminPanel;
  root.saveAllTexts = saveAllTexts;

})(window);
