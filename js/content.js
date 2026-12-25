/* Store content, media and domain settings. Text is inserted as text, never HTML. */
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const copy=[];
  const dynamic=new Set(['announcementText','announcementPhone','announcementHours','footerTagline','footerStoreName','currentYear','serviceCount','faqPayment','serviceGrid','categoryTabs','heroFeature','collectionGrid','picksGrid','stageMiniOffers','paymentShowcaseGrid','trustGrid','testimonialsGrid']);

  /* Determine which section a data-content element belongs to via DOM proximity */
  function getSection(el) {
    if (el.closest('.cart-drawer')) return 'cart';
    if (el.closest('#serviceDialog')) return 'dialog';
    if (el.classList.contains('skip-link')) return 'header';
    if (el.closest('.announcement')) return 'header';
    if (el.closest('.site-header')) return 'header';
    if (el.closest('.hero')) return 'hero';
    if (el.closest('#collections')) return 'collections';
    if (el.closest('#picks')) return 'collections';
    if (el.closest('#trust')) return 'collections';
    if (el.closest('#catalog')) return 'catalog';
    if (el.closest('#payments')) return 'payments';
    if (el.closest('#how')) return 'how';
    if (el.closest('#testimonials')) return 'testimonials';
    if (el.closest('#faq')) return 'faq';
    if (el.closest('.mobile-nav')) return 'nav';
    if (el.closest('.site-footer')) return 'footer';
    if (el.closest('.draft-preview-bar')) return 'misc';
    if (el.closest('.floating-contact')) return 'misc';
    return 'misc';
  }

  // Parts the current design no longer shows; their texts are not offered for editing.
  const RETIRED='.hero-searches,.stage-label';
  // Stable keys are stamped in HTML; only static storefront content is editable here.
  document.querySelectorAll('[data-content]').forEach(el=>{
    if (el.closest('#heroFeature')) return;
    const section = getSection(el);
    [...el.childNodes].forEach((node,i)=>{
      if(node.nodeType!==3 || !node.textContent.trim() || dynamic.has(el.id))return;
      copy.push({key:el.dataset.content+'-'+i,node,original:node.textContent,label:node.textContent.trim(),section,retired:Boolean(el.closest(RETIRED))});
    });
  });

  let current={};
  function render(settings){
    current=settings;
    document.body.style.setProperty('--red',settings.brandColor || '#e52d3f');
    document.querySelectorAll('.site-header img,.site-footer img').forEach(img=>{img.src=settings.logo || 'assets/logo.png';img.alt=settings.storeName;});
    for(const item of copy)if(item.node.isConnected)item.node.textContent=settings.content?.[item.key] ?? item.original;

    // Apply Layout Studio Variables
    const layout = settings.layout || {};
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--ui-scale', layout.siteScale ? (parseInt(layout.siteScale, 10)/100).toString() : '1');
    rootStyle.setProperty('--container-max', layout.containerMax || '1200px');
    rootStyle.setProperty('--grid-cols-desktop', layout.gridCols === 'auto' ? 'repeat(auto-fill, minmax(280px, 1fr))' : (layout.gridCols ? `repeat(${layout.gridCols}, 1fr)` : 'repeat(3, 1fr)'));
    rootStyle.setProperty('--card-gap', layout.cardGap || '20px');
    rootStyle.setProperty('--section-gap', layout.sectionGap || '56px');
    rootStyle.setProperty('--card-padding', layout.cardPadding || '18px');
    rootStyle.setProperty('--card-radius', layout.cardRadius || '16px');
    rootStyle.setProperty('--heading-align', layout.headingAlign || 'right');
    rootStyle.setProperty('--hero-align', layout.heroAlign || 'right');

    // Apply Section Ordering
    const secOrder = settings.sectionOrder || ['home','collections','picks','trust','catalog','payments','how','testimonials','faq'];
    secOrder.forEach((secId, i) => {
      const el = $(secId);
      if (el) el.style.order = String(i + 1);
    });

    // Apply Granular Visibility
    const vis = settings.sectionVisibility || {};
    for (const [id, visible] of Object.entries(vis)) {
      const el = $(id);
      if (el && id !== 'heroFeature') el.hidden = !visible || (id==='picks' && !$('picksGrid')?.children.length) || (id==='payments' && !$('paymentShowcaseGrid')?.children.length);
    }
    const compMap = {
      announcement: document.querySelector('.announcement'),
      header: document.querySelector('.site-header'),
      themeToggle: $('themeToggle'),
      cartButton: $('headerCartBtn'),
      mobileCart: $('mobileCartBtn'),
      heroSearches: document.querySelector('.hero-searches'),
      heroTags: document.querySelector('.hero-tags'),
      stageMiniOffers: $('stageMiniOffers'),
      catalogToolbar: document.querySelector('.catalog-toolbar'),
      categoryTabs: $('categoryTabs'),
      customBanner: document.querySelector('.custom-banner'),
      footer: document.querySelector('.site-footer')
    };
    for (const [key, el] of Object.entries(compMap)) {
      const shown = vis[key === 'mobileCart' ? 'cartButton' : key];
      if (el && shown !== undefined) el.hidden = shown === false;
    }
    const feature = $('heroFeature');
    if (feature) {
      feature.hidden = feature.dataset.eligible !== 'true' || vis.heroFeature === false;
      document.querySelector('.hero')?.classList.toggle('hero-without-feature', feature.hidden);
      const stage = feature.closest('.hero-stage');
      if (stage) stage.hidden = feature.hidden && (!$('stageMiniOffers')?.children.length || $('stageMiniOffers').hidden);
    }

    const base=settings.siteUrl || new URL('./',location.href).href.split('#')[0];
    document.querySelector('link[rel="canonical"]')?.setAttribute('href',base);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content',base);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content',settings.storeName+' | '+settings.tagline);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content',settings.tagline);
    document.querySelector('meta[property="og:site_name"]')?.setAttribute('content',settings.storeName);
    const logo=settings.logo?.startsWith('data:') ? new URL('assets/logo.png',base).href : new URL(settings.logo || 'assets/logo.png',base).href;
    document.querySelector('meta[property="og:image"]')?.setAttribute('content',logo);
    document.querySelector('meta[name="description"]')?.setAttribute('content',settings.tagline);
    const json=document.querySelector('script[type="application/ld+json"]');
    if(json)json.textContent=JSON.stringify({'@context':'https://schema.org','@type':'OnlineStore',name:settings.storeName,url:base,logo,description:settings.tagline});
  }

  function promoRow(p={}){
    return `<div class="form-grid promo-editor-row" data-promo-row>
      <label>الكود<input data-promo-code dir="ltr" maxlength="20" value="${esc(p.code||'')}" placeholder="MOX10"></label>
      <label>نوع الخصم<select data-promo-type><option value="percent"${p.type!=='amount'?' selected':''}>نسبة %</option><option value="amount"${p.type==='amount'?' selected':''}>مبلغ بالجنيه</option></select></label>
      <label>قيمة الخصم<input data-promo-value type="number" min="1" step="1" value="${esc(p.value??'')}"></label>
      <label>أقل إجمالي للطلب (اختياري)<input data-promo-min type="number" min="0" step="1" value="${esc(p.minTotal||'')}"></label>
      <label>آخر يوم (اختياري)<input data-promo-expires type="date" value="${esc(p.expires||'')}"></label>
      <label class="check-row"><input data-promo-active type="checkbox"${p.active!==false?' checked':''}> مفعّل</label>
      <button type="button" class="button button-outline small" data-promo-remove>حذف الكود</button>
    </div>`;
  }
  function loadEditor(settings){
    current=settings;

    // Site texts have their own section in the admin (js/texts-admin.js).
    const layout = settings.layout || {};
    const options = (selected, list) => list.map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');
    let html = `<details class="content-section"><summary>حجم الموقع ومحاذاة العناوين</summary>
      <div class="form-grid">
        <label>حجم الموقع على الكمبيوتر<select id="layoutSiteScale">${options(layout.siteScale || '100%', ['85%', '90%', '95%', '100%', '105%', '110%', '115%', '120%'].map(v => [v, v === '100%' ? '100% (الأصلي)' : v]))}</select></label>
        <label>عناوين الأقسام<select id="layoutHeadingAlign">${options(layout.headingAlign || 'right', [['right', 'على اليمين (الأصلي)'], ['center', 'في النص'], ['left', 'على الشمال']])}</select></label>
        <label>كلام أول الصفحة<select id="layoutHeroAlign">${options(layout.heroAlign || 'right', [['right', 'على اليمين (الأصلي)'], ['center', 'في النص']])}</select></label>
      </div>
    </details>`;

    /* 2. Homepage Section Reordering Studio */
    const sectionNames = {
      home: 'أول الصفحة والبطاقة المميزة',
      collections: 'الأقسام السريعة',
      picks: 'مختارات MOX',
      trust: 'مميزات المتجر',
      catalog: 'كل الخدمات والبحث',
      payments: 'طرق الدفع',
      how: 'خطوات الطلب',
      testimonials: 'تقييمات العملاء',
      faq: 'الأسئلة الشائعة',
    };
    const arrow = dir => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${root.MOX_ICONS?.['arrow-' + dir] || ''}</svg>`;
    const currentOrder = settings.sectionOrder || ['home','collections','picks','trust','catalog','payments','how','testimonials','faq'];
    html += `<details class="content-section"><summary>ترتيب أقسام الصفحة الرئيسية</summary>
      <div id="sectionOrderList" class="section-reorder-list">
        ${currentOrder.map((secId, idx) => `
          <div class="section-reorder-item" data-sec-id="${secId}">
            <div class="section-reorder-info">
              <span class="section-reorder-badge">#${idx + 1}</span>
              <span>${esc(sectionNames[secId] || secId)}</span>
            </div>
            <div class="admin-order-controls">
              <button type="button" class="admin-icon-btn sec-order-btn" data-sec-move="${secId}" data-dir="up" ${idx===0?'disabled':''} aria-label="ارفع القسم" title="ارفع">${arrow('up')}</button>
              <button type="button" class="admin-icon-btn sec-order-btn" data-sec-move="${secId}" data-dir="down" ${idx===currentOrder.length-1?'disabled':''} aria-label="نزّل القسم" title="نزّل">${arrow('down')}</button>
            </div>
          </div>
        `).join('')}
      </div>
    </details>`;

    /* 3. Granular Visibility Toggles */
    const visOptions = [
      { id: 'header', label: 'الشريط العلوي' },
      { id: 'announcement', label: 'الشريط الإعلاني' },
      { id: 'cartButton', label: 'زر سلة الطلبات' },
      { id: 'themeToggle', label: 'زر تبديل المظهر (فاتح/داكن)' },
      { id: 'home', label: 'أول الصفحة' },
      { id: 'heroTags', label: 'شارات الدفع والمتابعة أول الصفحة' },
      { id: 'heroFeature', label: 'البطاقة المميزة' },
      { id: 'collections', label: 'قسم التصنيفات السريعة' },
      { id: 'picks', label: 'قسم مختارات MOX' },
      { id: 'trust', label: 'قسم شارات الضمان' },
      { id: 'catalog', label: 'قسم كتالوج الخدمات بالكامل' },
      { id: 'catalogToolbar', label: 'شريط البحث والترتيب في الكتالوج' },
      { id: 'categoryTabs', label: 'تبويبات الأقسام في الكتالوج' },
      { id: 'discoveryPlay', label: 'اقتراح الخدمات التفاعلي «فاجئني بخدمة»' },
      { id: 'customBanner', label: 'بانر «خدمتك مش في القائمة؟»' },
      { id: 'payments', label: 'قسم طرق الدفع' },
      { id: 'how', label: 'قسم إزاي أطلب (الخطوات الثلاث)' },
      { id: 'testimonials', label: 'قسم آراء العملاء' },
      { id: 'faq', label: 'قسم الأسئلة الشائعة' },
      { id: 'footer', label: 'آخر الصفحة' }
    ];
    html += `<details class="content-section"><summary>إظهار وإخفاء أجزاء المتجر</summary>
      <div class="visibility-toggles-grid">
        ${visOptions.map(opt => `
          <label class="visibility-toggle-card">
            <input type="checkbox" data-section-setting="${opt.id}" ${settings.sectionVisibility?.[opt.id]!==false?'checked':''}>
            <span>${opt.label}</span>
          </label>
        `).join('')}
      </div>
    </details>`;

    /* Brand / Logo / URL / Audio controls */
    html += `<details class="content-section"><summary>الشعار وعنوان الموقع وأكواد الإعلانات والخصم</summary>
      <div class="form-grid"><label>لون العلامة الأساسي<input type="color" id="settingBrandColor" value="${esc(settings.brandColor || '#e52d3f')}"></label><label>صورة شعار المتجر<input id="settingLogo" value="${esc(settings.logo || 'assets/logo.png')}"><input type="file" id="settingLogoUpload" accept="image/png,image/jpeg,image/webp"></label></div>
      <label>العنوان المنشور للموقع<input id="settingSiteUrl" type="url" value="${esc(settings.siteUrl||'')}" placeholder="https://moxstore.vercel.app/"></label>
      <p>يحدّث canonical وبيانات المشاركة. عند تغيير الدومين نزّل ملفات SEO التالية وارفعها مع الموقع.</p>
      <button type="button" id="downloadSeo" class="button button-outline small">تنزيل sitemap.xml و robots.txt</button>
      <h4>قياس الإعلانات والزيارات</h4><p>حط رقم Meta Pixel (من Events Manager) وكود Google Analytics 4 (بيبدأ بـ G-). سيبهم فاضيين لو مش جاهزين؛ الموقع مش بيحمّل أي أكواد تتبع من غيرهم.</p>
      <div class="form-grid"><label>Meta Pixel ID<input id="settingMetaPixelId" inputmode="numeric" dir="ltr" value="${esc(settings.metaPixelId||'')}" placeholder="123456789012345"></label><label>Google Analytics 4<input id="settingGa4Id" dir="ltr" value="${esc(settings.ga4Id||'')}" placeholder="G-XXXXXXXXXX"></label></div>
      <h4>أكواد الخصم</h4><p>العميل يكتب الكود في آخر خطوة أو في السلة، والخصم يظهر في الإجمالي وفي رسالة الواتساب. الأكواد بتبقى ظاهرة في ملفات الموقع، فما تستخدمش أكواد سرية.</p>
      <div id="promoCodesEditor">${(settings.promoCodes||[]).map(promoRow).join('')}</div>
      <button type="button" id="addPromoCode" class="button button-outline small">+ إضافة كود خصم</button>
      <h4>تسجيلات مصرية عامة للخطوات الثلاث</h4><p>ارفع تسجيلاتك القصيرة حتى 100 كيلوبايت لكل ملف أو ضع روابط HTTPS. يمكن تخصيص التسجيلات لكل خدمة.</p><div id="globalAudioEditor" class="form-grid"></div>
    </details>`;

    /* Trust badges editor */
    html += `<details class="content-section"><summary>مميزات المتجر (الكلام اللي بيطمّن العميل)</summary><div id="trustContentEditor">${(settings.trustBadges||[]).map((b,i)=>`<div class="form-grid" data-trust-row="${i}"><label>العنوان<input data-trust-title value="${esc(b.title)}" maxlength="100"></label><label>الوصف<textarea data-trust-desc maxlength="500">${esc(b.desc)}</textarea></label><input type="hidden" data-trust-icon value="${esc(b.icon)}"></div>`).join('')}</div></details>`;

    $('contentSettingsEditor').innerHTML = html;

    /* Media editor */
    MoxCheckout.mediaEditor($('globalAudioEditor'),settings.stepAudio);

    /* Discount codes */
    $('addPromoCode').onclick=()=>{$('promoCodesEditor').insertAdjacentHTML('beforeend',promoRow());$('promoCodesEditor').lastElementChild?.querySelector('[data-promo-code]')?.focus();};
    $('promoCodesEditor').onclick=event=>{const btn=event.target.closest('[data-promo-remove]');if(btn){btn.closest('[data-promo-row]').remove();$('promoCodesEditor').dispatchEvent(new Event('input',{bubbles:true}));}};

    /* Logo upload handler */
    $('settingLogoUpload').onchange=async event=>{try{$('settingLogo').value=await MoxCheckout.readMedia(event.target.files[0],'image');$('settingLogo').dispatchEvent(new Event('input',{bubbles:true}));}catch(e){root.showToast(e.message);}};

    /* SEO download handler */
    $('downloadSeo').onclick=()=>{
      try{
        const u=new URL($('settingSiteUrl').value);if(u.protocol!=='https:'||u.search||u.hash)throw Error();
        const base=u.href.replace(/\/$/,'') + '/';
        // Reuse the site's full sitemap (home + every service page) with the new address.
        fetch('sitemap.xml',{cache:'no-store'}).then(r=>r.ok?r.text():Promise.reject()).then(xml=>{
          const locs=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>{try{const old=new URL(m[1]);return base+old.pathname.replace(/^\//,'');}catch(_){return '';}}).filter(Boolean);
          return locs.length?locs:[base];
        }).catch(()=>[base]).then(locs=>{
          download('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+locs.map(l=>'  <url><loc>'+esc(l)+'</loc></url>').join('\n')+'\n</urlset>\n','application/xml');
          download('robots.txt','User-agent: *\nAllow: /\nSitemap: '+base+'sitemap.xml\n','text/plain');
        });
      }catch(_){root.showToast('اكتب عنوان الموقع كامل ويبدأ بـ https الأول.');}
    };

    /* --- Section Reorder Click Listener --- */
    const orderList = $('sectionOrderList');
    if (orderList) {
      orderList.addEventListener('click', event => {
        const btn = event.target.closest('.sec-order-btn');
        if (!btn) return;
        const item = btn.closest('.section-reorder-item');
        if (!item) return;
        const dir = btn.dataset.dir;
        if (dir === 'up' && item.previousElementSibling) {
          item.parentNode.insertBefore(item, item.previousElementSibling);
        } else if (dir === 'down' && item.nextElementSibling) {
          item.parentNode.insertBefore(item.nextElementSibling, item);
        }
        const items = [...orderList.querySelectorAll('.section-reorder-item')];
        items.forEach((it, idx) => {
          const badge = it.querySelector('.section-reorder-badge');
          if (badge) badge.textContent = `#${idx + 1}`;
          const upBtn = it.querySelector('[data-dir="up"]');
          const downBtn = it.querySelector('[data-dir="down"]');
          if (upBtn) upBtn.disabled = idx === 0;
          if (downBtn) downBtn.disabled = idx === items.length - 1;
        });
        const form = $('settingsForm');
        if (form) form.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

  }

  function download(name,text,type){const a=document.createElement('a');const u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}

  function readEditor(){
    const saved = root.getAdminDraft?.().settings || current;
    const content={...(saved.content || {})};

    const layout = {
      ...(current.layout || {}),
      siteScale: $('layoutSiteScale')?.value || '100%',
      headingAlign: $('layoutHeadingAlign')?.value || 'right',
      heroAlign: $('layoutHeroAlign')?.value || 'right'
    };

    const sectionOrder = [...($('sectionOrderList')?.querySelectorAll('[data-sec-id]') || [])]
      .map(el => el.dataset.secId)
      .filter(Boolean);

    return {
      siteUrl: $('settingSiteUrl')?.value.trim() || '',
      metaPixelId: $('settingMetaPixelId')?.value.trim() || '',
      ga4Id: $('settingGa4Id')?.value.trim() || '',
      promoCodes: [...($('promoCodesEditor')?.querySelectorAll('[data-promo-row]') || [])]
        .map(row=>({
          code: row.querySelector('[data-promo-code]').value.trim().toUpperCase(),
          type: row.querySelector('[data-promo-type]').value,
          value: Number(row.querySelector('[data-promo-value]').value),
          minTotal: Number(row.querySelector('[data-promo-min]').value) || 0,
          expires: row.querySelector('[data-promo-expires]').value,
          active: row.querySelector('[data-promo-active]').checked
        }))
        .filter(p=>p.code),
      logo: $('settingLogo')?.value.trim() || 'assets/logo.png',
      brandColor: $('settingBrandColor')?.value || '#e52d3f',
      content,
      layout,
      sectionOrder: sectionOrder.length ? sectionOrder : (current.sectionOrder || ['home','collections','picks','trust','catalog','payments','how','testimonials','faq']),
      stepAudio: [...($('globalAudioEditor')?.querySelectorAll('[data-audio-index]') || [])].map(el=>el.value.trim()),
      sectionVisibility: {...(current.sectionVisibility||{}),...Object.fromEntries([...(document.querySelectorAll('[data-section-setting]') || [])].map(el=>[el.dataset.sectionSetting,el.checked]))},
      trustBadges: [...($('trustContentEditor')?.children || [])].map(el=>({
        title: el.querySelector('[data-trust-title]')?.value || '',
        desc: el.querySelector('[data-trust-desc]')?.value || '',
        icon: el.querySelector('[data-trust-icon]')?.value || 'shield'
      }))
    };
  }
  root.MoxContent={render,loadEditor,readEditor,getCopyItems:()=>copy.filter(item=>!item.retired)};
})(window);
