/**
 * MOX STORE — Main Application & Storefront Controller
 * Integrates modular subsystems: Config, Image, Order, GitHub, CatalogParser, and Search.
 * Implements high-performance storefront, accessible dialogs, and a full-featured admin experience.
 */
(function () {
  'use strict';

  // Ensure dependencies are loaded
  const Config = window.MoxConfig || {};
  const ImageUtils = window.MoxImage || {};
  const OrderUtils = window.MoxOrder || {};
  const CatalogParser = window.MoxCatalogParser || {};
  const SearchEngine = window.MoxSearch || {};

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // Bilingual names "عربي — English" show as an Arabic title with a quiet English subtitle.
  const serviceNameHtml = name => {
    const [ar, ...rest] = String(name || '').split(' — ');
    const en = rest.join(' — ');
    return en && /[A-Za-z]/.test(en) && !/[\u0600-\u06ff]/.test(en) ? `<span class="svc-name-ar">${esc(ar)}</span><span class="svc-name-en" dir="ltr"><span class="sr-only"> — </span>${esc(en)}</span>` : esc(ar);
  };
  window.MoxServiceNameHtml = serviceNameHtml;

  const money = n => Number(n).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
  // Retired PUBG promotion: cached/cloud catalogs may still contain the old reference price.
  const hasPlanDiscount = (service, plan) => Boolean(plan &&
    !(service?.id === 'pubg' && plan.id === 'pubg-1') &&
    plan.originalPrice && plan.originalPrice > plan.price);

  const icon = name => {
    const icons = window.MOX_ICONS || {};
    const svgInner = icons[name] || icons['globe'] || '';
    return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${svgInner}</svg>`;
  };

  function hydrateIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach(el => {
      const iconName = el.dataset.icon;
      const markup = icon(iconName);
      el.outerHTML = el.id ? markup.replace('<svg ', `<svg id="${esc(el.id)}" `) : markup;
    });
  }
  window.hydrateIcons = hydrateIcons;

  // --- Initial Catalog Loading ---
  let live;
  try {
    live = CatalogParser.validate(window.MOX_CATALOG);
  } catch (error) {
    console.error('Fatal: Failed to parse initial catalog:', error);
    const grid = $('serviceGrid');
    if (grid) {
      grid.innerHTML = '<div class="empty-state"><h3>تعذّر تحميل كتالوج الخدمات</h3><p>يرجى التأكد من وجود ملف assets/catalog.js بصيغة صحيحة.</p></div>';
    }
    hydrateIcons();
    return;
  }

  // --- Application State ---
  let preview = false;
  let draft = null;
  let baseData = null;
  let adminOpen = false;
  let sha = null;

  let category = 'all';
  let query = '';
  let sort = 'featured';

  let selectedService = null;
  let selectedPlan = null;
  let editingServiceId = null;
  let editingCategoryId = null;
  let editingPaymentMethodId = null;
  let dialogSelectedPaymentId = null;
  let cartSelectedPaymentId = null;

  let editorDirty = false;
  let settingsDirty = false;
  let categoryDirty = false;
  let paymentDirty = false;
  let publishing = false;
  let toastTimer = null;
  let activeServicesView = 'services'; // 'services' or 'master-plans'
  let masterPlanSearchQuery = '';
  let masterPlanCatFilter = 'all';
  let masterPlanSrvFilter = 'all';
  let masterPlanStatusFilter = 'all';
  let ordersCache = null; // Filled once, then kept current by the live listener: searching must not re-read the cloud.
  let repoUpdatedAt = window.MOX_CATALOG?.updatedAt || null; // Version of assets/catalog.js this page was served with.

  const viewData = () => (preview && draft ? draft : live);

  // --- Storage & Session Helpers ---
  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (_) { return false; }
  }
  function draftKey() {
    return 'mox.admin.draft.v2:' + location.host + location.pathname + ':local';
  }
  function isDirty() {
    return Boolean(draft && baseData && JSON.stringify(draft) !== JSON.stringify(baseData));
  }
  function saveDraft() {
    if (!draft) return;
    const saved = storageSet(draftKey(), JSON.stringify({
      data: draft,
      base: baseData,
      sha,
      timestamp: Date.now()
    }));
    if (!saved) {
      showAdminMessage('المتصفح لا يسمح بحفظ المسودة تلقائيًا. يُرجى تنزيل نسخة JSON احتياطية قبل إغلاق الصفحة.');
    }
    updateAdminStatus();
  }

  // --- UI Feedback & Modals ---
  function toast(message) {
    clearTimeout(toastTimer);
    const toastEl = $('toast');
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, Math.max(4200, String(message).length * 70)); // Long instructions need longer to read
  }

  function showAdminMessage(message) {
    const el = $('adminMessage');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function closeDialog(id) {
    const el = $(id);
    if (el && typeof el.close === 'function') el.close();
  }

  /** Western digits everywhere in the admin; order times come from the timestamp, not the saved text. */
  const adminDate = ms => new Date(ms).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const orderDate = order => Number(order.timestamp) ? adminDate(Number(order.timestamp)) : (order.dateStr || '—');
  const canAdmin = action => !window.MoxAdminAuth || window.MoxAdminAuth.hasPermission(action);

  let confirmResolver = null;
  function confirmAction(title, message, label = 'تأكيد') {
    if (confirmResolver) return Promise.resolve(false);
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = message;
    $('confirmAccept').textContent = label;
    $('confirmDialog').showModal();
    return new Promise(resolve => { confirmResolver = resolve; });
  }

  window.confirmAdminAction = confirmAction;

  function resolveConfirm(value) {
    $('confirmDialog').close();
    const done = confirmResolver;
    confirmResolver = null;
    done?.(value);
  }

  $('confirmAccept')?.addEventListener('click', () => resolveConfirm(true));
  $('confirmCancel')?.addEventListener('click', () => resolveConfirm(false));
  $('confirmDialog')?.addEventListener('cancel', event => {
    event.preventDefault();
    resolveConfirm(false);
  });

  // --- Clipboard Action Helpers ---
  async function copyPaymentText(text, label = 'القيمة') {
    if (!text) return false;
    const success = await OrderUtils.copyToClipboard(text);
    if (success) {
      toast(`تم نسخ ${label}: ${text}`);
    } else {
      toast(`${label}: ${text}`);
    }
    return success;
  }

  async function copyVodafoneNumber() {
    const data = viewData();
    const pm = (data.paymentMethods || []).find(m => (m.id === 'vodafone-cash' || m.id.includes('vodafone')) && m.enabled);
    const phone = pm?.number || data.settings?.paymentPhone || '01064870491';
    await copyPaymentText(phone, 'رقم فودافون كاش');
  }

  async function copyInstapayAddress() {
    const data = viewData();
    const pm = (data.paymentMethods || []).find(m => (m.id === 'instapay' || m.id.includes('insta')) && m.enabled);
    const instapay = pm?.number || data.settings?.instapay;
    if (!instapay) {
      toast('طريقة الدفع عبر إنستاباي غير مفعلة حاليًا.');
      return;
    }
    await copyPaymentText(instapay, 'عنوان إنستاباي');
  }

  document.querySelectorAll('.copy-vodafone-quick').forEach(btn => {
    btn.addEventListener('click', copyVodafoneNumber);
  });

  document.querySelectorAll('.copy-instapay-quick').forEach(btn => {
    btn.addEventListener('click', copyInstapayAddress);
  });

  // --- Dynamic Customer Payment Methods Rendering (Professional Selector) ---
  function renderPaymentMethodsList(containerEl, currentSelectedId, radioName) {
    if (!containerEl) return null;
    const data = viewData();
    const enabledMethods = (data.paymentMethods || []).filter(pm => pm.enabled);

    if (enabledMethods.length === 0) {
      containerEl.innerHTML = `
        <div class="field-hint" style="padding: 14px; background: #f8fafc; border-radius: var(--radius-md); border: 1px dashed var(--line); text-align: center;">
          سيتم التنسيق وتحديد طريقة الدفع المناسبة معك مباشرة عبر محادثة واتساب.
        </div>
      `;
      return null;
    }

    const selectedId = enabledMethods.some(pm => pm.id === currentSelectedId)
      ? currentSelectedId
      : enabledMethods[0].id;

    containerEl.innerHTML = enabledMethods.map(pm => {
      const isSelected = pm.id === selectedId;
      const cleanName = esc(pm.name.replace(/\s*\([^)]*\)/g, ''));
      const englishName = esc(({ 'vodafone-cash': 'Vodafone Cash', instapay: 'InstaPay', telda: 'Telda' })[pm.id]
        || pm.name.match(/\(([A-Za-z][^)]*)\)/)?.[1] || '');
      return `
        <div class="payment-card ${isSelected ? 'selected' : ''}" data-pm-id="${esc(pm.id)}">
          <div class="payment-card-header" role="button" tabindex="0" aria-label="${cleanName}${englishName ? ' — ' + englishName : ''}" aria-expanded="${isSelected ? 'true' : 'false'}" aria-pressed="${isSelected ? 'true' : 'false'}">
            <span class="custom-radio ${isSelected ? 'checked' : ''}" aria-hidden="true"></span>
            <input type="radio" name="${esc(radioName)}" value="${esc(pm.id)}" ${isSelected ? 'checked' : ''} style="display:none;">
            <div class="payment-icon-wrap">
              ${icon(pm.icon || 'wallet-cards')}
            </div>
            <div class="payment-info-title">
              <strong dir="auto">${cleanName}</strong>
              ${englishName ? `<span class="payment-name-en" lang="en" dir="ltr">${englishName}</span>` : ''}
            </div>
          </div>

          <div class="payment-details-drawer ${isSelected ? 'open' : ''}">
            <div class="payment-drawer-card">
              <div class="drawer-header-banner">
                <div class="drawer-header-title">
                  <span class="drawer-header-icon">${icon(pm.icon || 'wallet-cards')}</span>
                  <span>بيانات التحويل عبر <strong dir="auto">${esc(pm.name)}</strong></span>
                </div>
                <span class="drawer-secure-pill">${icon('shield-check')} <span>فوري ومؤكد</span></span>
              </div>

              <div class="payment-drawer-content">
                ${pm.number ? `
                  <div class="drawer-field">
                    <div class="drawer-field-info">
                      <span class="drawer-label">
                        ${icon('credit-card')}
                        <span>رقم المحفظة / التحويل:</span>
                      </span>
                      <code class="drawer-val" dir="ltr">${esc(pm.number)}</code>
                    </div>
                    <button type="button" class="drawer-copy-btn" data-copy-type="number" data-value="${esc(pm.number)}" title="نسخ رقم التحويل">
                      ${icon('copy')}
                      <span>نسخ الرقم</span>
                    </button>
                  </div>
                ` : ''}

                ${pm.accountName ? `
                  <div class="drawer-field">
                    <div class="drawer-field-info">
                      <span class="drawer-label">
                        ${icon('user')}
                        <span>اسم المستلم:</span>
                      </span>
                      <strong class="drawer-val-text">${esc(pm.accountName)}</strong>
                    </div>
                    <button type="button" class="drawer-copy-btn" data-copy-type="account" data-value="${esc(pm.accountName)}" title="نسخ اسم الحساب">
                      ${icon('copy')}
                      <span>نسخ الاسم</span>
                    </button>
                  </div>
                ` : ''}

                ${pm.link ? `
                  <div class="drawer-field has-link">
                    <span class="drawer-label">
                      ${icon('external-link')}
                      <span>رابط الدفع:</span>
                    </span>
                    <div class="drawer-actions-row">
                      <button type="button" class="drawer-copy-btn" data-copy-type="link" data-value="${esc(pm.link)}" title="نسخ رابط الدفع">
                        ${icon('copy')}
                        <span>نسخ الرابط</span>
                      </button>
                      <a href="${esc(pm.link)}" target="_blank" rel="noopener noreferrer" class="drawer-link-btn" title="فتح رابط الدفع في نافذة جديدة">
                        ${icon('external-link')}
                        <span>فتح الرابط</span>
                      </a>
                    </div>
                  </div>
                ` : ''}

                ${pm.description ? `
                  <div class="drawer-desc">
                    ${icon('info')}
                    <span>${esc(pm.description)}</span>
                  </div>
                ` : `
                  <div class="drawer-desc">
                    ${icon('info')}
                    <span>حوّل المبلغ المحدد، ثم أرفق إشعار أو سكرين شوت التحويل في شات واتساب للتأكيد والتنفيذ فوراً.</span>
                  </div>
                `}
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    return selectedId;
  }

  function setupPaymentListListeners(containerEl, onSelectionChange) {
    if (!containerEl) return;
    containerEl.addEventListener('keydown', event => {
      if (event.target.matches('.payment-card-header') && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault(); event.target.click();
      }
    });
    containerEl.addEventListener('click', async event => {
      const copyBtn = event.target.closest('[data-copy-type]');
      if (copyBtn) {
        event.stopPropagation();
        event.preventDefault();
        const type = copyBtn.dataset.copyType;
        const val = copyBtn.dataset.value;
        const label = type === 'number' ? 'رقم التحويل' : (type === 'account' ? 'اسم صاحب الحساب' : 'رابط الدفع');
        await copyPaymentText(val, label);
        const originalHtml = copyBtn.innerHTML;
        copyBtn.innerHTML = `${icon('check')} <span>تم النسخ!</span>`;
        copyBtn.classList.add('copied');
        setTimeout(() => { 
          copyBtn.innerHTML = originalHtml; 
          copyBtn.classList.remove('copied');
        }, 1800);
        return;
      }

      const linkBtn = event.target.closest('.drawer-link-btn');
      if (linkBtn) {
        event.stopPropagation();
        return;
      }

      // Clicking inside the details drawer (selecting text, reading) should not collapse or toggle
      if (event.target.closest('.payment-details-drawer')) {
        return;
      }

      const card = event.target.closest('.payment-card');
      if (card) {
        const pmId = card.dataset.pmId;
        const currentDrawer = card.querySelector('.payment-details-drawer');
        const isCurrentlyOpen = currentDrawer && currentDrawer.classList.contains('open');

        if (isCurrentlyOpen) {
          // Collapse the open method on re-click
          card.classList.remove('selected', 'drawer-expanded');
          const radioSpan = card.querySelector('.custom-radio');
          if (radioSpan) radioSpan.classList.remove('checked');
          if (currentDrawer) currentDrawer.classList.remove('open');
          const hdr = card.querySelector('.payment-card-header');
          if (hdr) {
            hdr.setAttribute('aria-expanded', 'false');
            hdr.setAttribute('aria-pressed', 'false');
          }
        } else {
          // Open clicked method and automatically collapse all other methods
          containerEl.querySelectorAll('.payment-card').forEach(c => {
            const isThis = c.dataset.pmId === pmId;
            c.classList.toggle('selected', isThis);
            c.classList.toggle('drawer-expanded', isThis);
            const radioSpan = c.querySelector('.custom-radio');
            if (radioSpan) radioSpan.classList.toggle('checked', isThis);
            const drawer = c.querySelector('.payment-details-drawer');
            if (drawer) drawer.classList.toggle('open', isThis);
            const hdr = c.querySelector('.payment-card-header');
            if (hdr) {
              hdr.setAttribute('aria-expanded', String(isThis));
              hdr.setAttribute('aria-pressed', String(isThis));
            }
            const radioInput = c.querySelector('input[type=radio]');
            if (radioInput) radioInput.checked = isThis;
          });
        }

        if (typeof onSelectionChange === 'function') {
          onSelectionChange(pmId);
        }
      }
    });
  }

  setupPaymentListListeners($('dialogPaymentMethods'), id => {
    dialogSelectedPaymentId = id;
  });

  setupPaymentListListeners($('cartPaymentMethods'), id => {
    cartSelectedPaymentId = id;
  });

  // --- Trust & Testimonials Dynamic Rendering ---
  function renderTrustAndTestimonials() {
    const badges = viewData().settings.trustBadges || Config.TRUST_BADGES || [];
    $('trustGrid').innerHTML = badges.map(b => '<div class="trust-card"><div class="trust-icon">'+icon(b.icon)+'</div><div class="trust-info"><h3>'+esc(b.title)+'</h3><p>'+esc(b.desc)+'</p></div></div>').join('');
    MoxReviews.render(viewData());
  }

  // --- Storefront Rendering ---
  function renderStore() {
    const data = viewData();
    const s = data.settings;

    // Header & Announcements
    if ($('announcementText')) $('announcementText').textContent = s.announcement;
    if ($('announcementPhone')) $('announcementPhone').textContent = s.paymentPhone;
    if ($('announcementHours')) $('announcementHours').textContent = s.workingHours || 'متاحون 24 ساعة يوميًا';
    if ($('footerTagline')) $('footerTagline').textContent = s.tagline;
    if ($('footerStoreName')) $('footerStoreName').textContent = s.storeName;
    if ($('faqPayment')) $('faqPayment').textContent = s.paymentPhone;
    if ($('currentYear')) $('currentYear').textContent = new Date().getFullYear();

    // InstaPay quick copy visibility in hero and footer: strictly respects enabled flag
    const instapayMethod = (data.paymentMethods || []).find(m => (m.id === 'instapay' || m.id.includes('insta')) && m.enabled);
    const hasInsta = Boolean(instapayMethod);
    if ($('heroInstaBtn')) $('heroInstaBtn').hidden = !hasInsta;
    if ($('footerInstaBtn')) $('footerInstaBtn').hidden = !hasInsta;

    const visibleServices = data.services.filter(srv => srv.visible);
    if ($('serviceCount')) $('serviceCount').textContent = visibleServices.length;

    // Social media links (Facebook, Instagram, TikTok, Telegram)
    const showFb = Boolean(s.facebook && s.facebookEnabled !== false);
    const showIg = Boolean(s.instagram && s.instagramEnabled !== false);
    const showTiktok = Boolean(s.tiktok && s.tiktokEnabled !== false);
    const showTelegram = Boolean(s.telegram && s.telegramEnabled !== false);

    if ($('facebookLink')) {
      $('facebookLink').hidden = !showFb;
      if (showFb) $('facebookLink').href = s.facebook;
    }
    if ($('instagramLink')) {
      $('instagramLink').hidden = !showIg;
      if (showIg) $('instagramLink').href = s.instagram;
    }
    if ($('tiktokLink')) {
      $('tiktokLink').hidden = !showTiktok;
      if (showTiktok) $('tiktokLink').href = s.tiktok;
    }
    if ($('telegramLink')) {
      $('telegramLink').hidden = !showTelegram;
      if (showTelegram) $('telegramLink').href = s.telegram;
    }
    if ($('footerSocialLinks')) {
      $('footerSocialLinks').hidden = !showFb && !showIg && !showTiktok && !showTelegram;
    }

    document.title = `${s.storeName} | ${s.tagline}`;
    MoxContent.render(s);
    window.MoxAnalytics?.init(s);

    // Ensure selected category is valid
    if (!data.categories.some(c => c.id === category && c.id !== 'custom')) {
      category = 'all';
    }

    // Render Category Navigation Tabs with dynamic badges
    const allTab = { id: 'all', name: 'كل الخدمات', icon: 'layout-grid', count: visibleServices.length };
    const categoryTabs = [
      allTab,
      ...data.categories.filter(c => c.id !== 'custom').map(c => ({
        ...c,
        count: visibleServices.filter(srv => srv.category === c.id).length
      }))
    ];

    $('categoryTabs').innerHTML = categoryTabs.map(c => `
      <button type="button" data-category="${esc(c.id)}" aria-pressed="${c.id === category}">
        <span class="category-symbol" aria-hidden="true">${icon(c.icon)}</span>
        <span class="category-name">${esc(c.name)}</span>
      </button>
    `).join('');

  // --- Dynamic Featured Card Rendering ---
  function renderFeaturedCard(cardData, visibleServices) {
    const heroFeatureEl = $('heroFeature');
    if (!heroFeatureEl) return;

    const isEnabled = cardData ? cardData.enabled !== false : true;
    heroFeatureEl.dataset.eligible = 'false';
    heroFeatureEl.dataset.size = cardData?.size || 'standard';
    heroFeatureEl.style.setProperty('--feature-width', `${cardData?.widthPercent || 100}%`);
    if (!isEnabled) {
      heroFeatureEl.hidden = true;
      document.querySelector('.hero')?.classList.add('hero-without-feature');
      return;
    }

    heroFeatureEl.hidden = false;
    document.querySelector('.hero')?.classList.remove('hero-without-feature');

    // Theme classes
    const theme = cardData?.theme || 'red';
    heroFeatureEl.classList.remove('hero-theme-red', 'hero-theme-purple', 'hero-theme-blue', 'hero-theme-emerald', 'hero-theme-amber', 'hero-theme-dark');
    heroFeatureEl.classList.add(`hero-theme-${theme}`);

    // Resolve target service and plan
    const targetService = cardData?.serviceId
      ? visibleServices.find(srv => srv.id === cardData.serviceId && srv.available !== false && srv.status !== 'unavailable')
      : (visibleServices.find(srv => srv.id === 'pubg') || visibleServices.find(srv => srv.featured));

    const targetPlan = (targetService && cardData?.planId)
      ? targetService.plans?.find(p => p.id === cardData.planId && p.available)
      : (targetService?.plans?.find(p => p.id === 'pubg-8' && p.available) || targetService?.plans?.find(p => p.available));

    if (!targetService || !targetPlan) {
      heroFeatureEl.hidden = true;
      return;
    }
    heroFeatureEl.dataset.eligible = 'true';

    // Badge
    if ($('heroBadge')) {
      $('heroBadge').textContent = cardData?.badge || 'الأكثر طلبًا';
    }

    // Icon / Image
    if ($('heroIcon')) {
      const iconVal = cardData?.icon || 'gamepad-2';
      if (iconVal.startsWith('http://') || iconVal.startsWith('https://') || iconVal.startsWith('data:') || iconVal.startsWith('./') || iconVal.startsWith('/')) {
        $('heroIcon').innerHTML = `<img src="${esc(iconVal)}" alt="أيقونة العرض" style="width:24px;height:24px;object-fit:contain;">`;
      } else {
        $('heroIcon').innerHTML = icon(iconVal);
      }
    }

    // Titles
    if ($('heroTitleLine1')) {
      $('heroTitleLine1').textContent = cardData?.titleLine1 || 'PLAY MORE';
    }
    if ($('heroTitleLine2')) {
      $('heroTitleLine2').textContent = cardData?.titleLine2 || 'WITH MOX.';
    }

    // Description
    if ($('heroDescription')) {
      $('heroDescription').textContent = cardData?.description || (targetService ? targetService.description : 'شحن فوري ومضمون مع MOX.');
    }

    // Offer Quantity
    if ($('heroQuantity')) {
      const qVal = String(targetPlan.label).trim();
      const match = qVal.match(/^(\d+[\d.,]*)\s*(.*)$/);
      if (match) {
        $('heroQuantity').innerHTML = `${esc(match[1])} <small>${esc(match[2] || 'شدة')}</small>`;
      } else {
        $('heroQuantity').innerHTML = esc(qVal);
      }
    }

    // Offer Price
    if ($('heroPrice')) {
      const pVal = String(money(targetPlan.price) + ' جنيه').trim();
      const match = pVal.match(/^(\d+[\d.,]*)\s*(.*)$/);
      if (match) {
        $('heroPrice').innerHTML = `${esc(match[1])} <small>${esc(match[2] || 'جنيه')}</small>`;
      } else {
        $('heroPrice').innerHTML = esc(pVal);
      }
    }

    // Action button
    const heroBtn = $('heroActionButton') || heroFeatureEl.querySelector('[data-open-service]');
    if (heroBtn) {
      if ($('heroButtonText')) {
        $('heroButtonText').textContent = cardData?.buttonText || 'اطلب العرض الآن';
      }
      const srvId = cardData?.serviceId || targetService?.id;
      const plnId = cardData?.planId || targetPlan?.id;
      if (srvId) {
        heroBtn.dataset.openService = srvId;
        if (plnId) {
          heroBtn.dataset.plan = plnId;
        } else {
          delete heroBtn.dataset.plan;
        }
      }
    }

    // Tagline
    if ($('heroTagline')) {
      $('heroTagline').textContent = cardData?.tagline || 'MOX / FEATURED';
    }
  }

  // Hero Featured Offer (Dynamic from catalog config)
  renderFeaturedCard(data.featuredCard, visibleServices);

    renderTrustAndTestimonials();
    window.MoxStorefront?.render(data, { icon, esc, money });
    MoxContent.render(s);
    renderGrid();
    renderCart();
  }

  function serviceCardHtml(s, categoryName) {
    const minPrice = SearchEngine.minPrice(s);
    const minPlan = (s.plans || []).find(p => p.available && p.price === minPrice);
    const several = new Set((s.plans || []).filter(p => p.available).map(p => p.price)).size > 1;
    const image = s.mobileImage || s.image || window.MoxServiceArt?.mobile(s.id) || '';
    const isUnavailable = s.available === false || s.status === 'unavailable';
    const badge = isUnavailable ? '<span class="mx-card-badge">غير متاح حاليًا</span>'
      : s.badge && s.id !== 'pubg' ? `<span class="mx-card-badge">${esc(s.badge)}</span>` : '';
    const discount = minPlan && hasPlanDiscount(s, minPlan) ? `<del>${money(minPlan.originalPrice)}</del>` : '';
    const price = minPrice === null
      ? `<strong class="is-quote">${s.plans?.length ? 'غير متاحة حاليًا' : 'حسب الطلب'}</strong>`
      : `${several ? '<span>من</span> ' : ''}<strong><bdi>${money(minPrice)}</bdi></strong> <small>ج.م</small>${discount}`;
    return `
      <article class="service-card mx-card ${isUnavailable ? 'is-unavailable' : ''}" data-open-service="${esc(s.id)}" role="button" tabindex="0" aria-label="${esc('عرض وتفاصيل خدمة ' + s.name)}">
        <div class="mx-card-art">${badge}${image ? `<img src="${esc(image)}" alt="" width="480" height="480" loading="lazy" decoding="async">` : icon(s.icon)}</div>
        <div class="mx-card-body">
          <span class="mx-card-cat">${esc(categoryName)}</span>
          <h3>${serviceNameHtml(s.name)}</h3>
          <p class="mx-card-price">${price}</p>
        </div>
      </article>`;
  }

  function renderGrid() {
    const data = viewData();
    const services = SearchEngine.filter(data, { query, category, sort });

    if ($('resultsTitle')) {
      $('resultsTitle').textContent = query
        ? 'نتائج البحث'
        : (category === 'all' ? 'كل الخدمات' : (data.categories.find(c => c.id === category)?.name || 'الخدمات'));
    }

    if ($('resultCount')) {
      $('resultCount').textContent = `${services.length} خدمة متاحة`;
    }

    if ($('emptyState')) $('emptyState').hidden = services.length > 0;
    if ($('clearSearch')) $('clearSearch').hidden = !query;

    const grid = $('serviceGrid');
    if (!grid) return;

    const catName = id => data.categories.find(c => c.id === id)?.name || '';
    // The full catalog reads as one shelf per category; a filter, search or sort shows one plain grid.
    const shelves = category === 'all' && !query.trim() && sort === 'featured';
    grid.classList.toggle('mx-shelves', shelves);
    grid.innerHTML = shelves ? data.categories.map(c => {
      const items = services.filter(s => s.category === c.id);
      if (!items.length) return '';
      return `
        <section class="mx-shelf" aria-labelledby="shelf-${esc(c.id)}">
          <div class="mx-shelf-head">
            <h3 id="shelf-${esc(c.id)}"><span class="mx-shelf-icon" aria-hidden="true">${icon(c.icon)}</span>${esc(c.name)} <small>${items.length}</small></h3>
            ${items.length > 3 ? `<button type="button" class="mx-shelf-all" data-show-category="${esc(c.id)}" aria-label="${esc('عرض كل خدمات ' + c.name)}">عرض الكل ${icon('arrow-left')}</button>` : ''}
          </div>
          <div class="mx-rail">${items.map(s => serviceCardHtml(s, c.name)).join('')}</div>
        </section>`;
    }).join('') : services.map(s => serviceCardHtml(s, catName(s.category))).join('');
    window.MoxStorefront?.refresh();
    window.MoxMobileUI?.refresh(data);
    window.MoxCare?.refresh(data);
  }

  // --- Filtering & Search Event Handlers ---
  function applyFilters() {
    query = $('searchInput')?.value || '';
    if ($('discoverySearch')) $('discoverySearch').value = query;
    sort = $('sortSelect')?.value || 'featured';
    renderGrid();
  }

  $('searchInput')?.addEventListener('input', applyFilters);
  $('sortSelect')?.addEventListener('change', applyFilters);

  $('categoryTabs')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-category]');
    if (!btn) return;
    category = btn.dataset.category;
    $('categoryTabs').querySelectorAll('button').forEach(el => {
      el.setAttribute('aria-pressed', String(el === btn));
    });
    renderGrid();
    window.MoxStorefront?.scrollToServices();
  });

  $('serviceGrid')?.addEventListener('click', event => {
    const all = event.target.closest('[data-show-category]');
    if (!all) return;
    [...$('categoryTabs').querySelectorAll('[data-category]')].find(b => b.dataset.category === all.dataset.showCategory)?.click();
  });

  function resetFilters() {
    category = 'all';
    query = '';
    sort = 'featured';
    if ($('searchInput')) $('searchInput').value = '';
    if ($('discoverySearch')) $('discoverySearch').value = '';
    if ($('sortSelect')) $('sortSelect').value = 'featured';
    renderStore();
  }

  $('clearSearch')?.addEventListener('click', () => {
    if ($('searchInput')) {
      $('searchInput').value = '';
      applyFilters();
      $('searchInput').focus();
    }
  });
  $('resetFilters')?.addEventListener('click', resetFilters);

  // --- Order Dialog & Workflow ---
  let serviceReviewVersion = '';
  let cartReviewVersion = '';
  function orderVersion(service) {
    const data = viewData();
    return JSON.stringify([service || data.services, data.paymentMethods, data.settings.whatsapp]);
  }
  function ensureServiceCurrent() {
    const service = viewData().services.find(s => s.id === selectedService);
    if (!service) {
      toast('الخدمة لم تعد متاحة. بياناتك محفوظة في هذه النافذة للمراجعة.');
      return false;
    }
    if (serviceReviewVersion !== orderVersion(service)) {
      const values = MoxCheckout.values($('fulfillmentFields'), false);
      const note = $('orderNote')?.value || '';
      const quote = $('quoteDetails')?.value || '';
      openService(service, selectedPlan);
      MoxCheckout.renderFields($('fulfillmentFields'), service, values);
      if ($('orderNote')) $('orderNote').value = note;
      if ($('quoteDetails')) $('quoteDetails').value = quote;
      toast('اتحدثت بيانات الطلب أو السعر. بياناتك محفوظة؛ راجع العرض وأكد الطلب من جديد.');
      return false;
    }
    if (!OrderUtils.isAvailable(service) || (service.plans.length && !service.plans.some(p => p.id === selectedPlan && p.available))) {
      toast('الخدمة أو العرض غير متاح حاليًا. اختار عرضًا متاحًا قبل المتابعة.');
      return false;
    }
    return true;
  }
  // Applies the customer's discount code to a new order. Returns the line for WhatsApp, or null.
  function orderPromo(orderObj, settings) {
    const promo = window.MoxPromo?.current(settings, orderObj.total);
    const discount = promo ? window.MoxPromo.discountFor(promo, orderObj.total) : 0;
    if (!discount) return null;
    const before = orderObj.total;
    orderObj.total = Math.max(0, before - discount);
    return { line: window.MoxPromo.describe(promo, discount), before, total: orderObj.total };
  }
  function notePromo(orderObj, promoInfo) {
    if (!promoInfo) return;
    orderObj.notes = [orderObj.notes, promoInfo.line].filter(Boolean).join('\n').slice(0, 2000);
  }
  // Discount shown on a copied order text, without touching any order.
  function previewPromo(settings, total) {
    const promo = window.MoxPromo?.current(settings, total);
    const discount = promo ? window.MoxPromo.discountFor(promo, total) : 0;
    return discount ? { line: window.MoxPromo.describe(promo, discount), before: total, total: total - discount } : null;
  }

  function openService(idOrService, planId) {
    const data = viewData();
    let service;
    if (typeof idOrService === 'object' && idOrService !== null) {
      service = idOrService;
    } else {
      service = data.services.find(s => s.id === idOrService && (adminOpen || s.visible));
    }
    if (!service) {
      toast('الخدمة غير متاحة حاليًا.');
      return;
    }

    selectedService = service.id;
    serviceReviewVersion = orderVersion(service);
    selectedPlan = (service.plans || []).some(p => p.id === planId && p.available) ? planId : ((service.plans || []).find(p => p.available)?.id || null);

    const categoryObj = data.categories.find(c => c.id === service.category);
    const categoryName = categoryObj?.name || 'خدمات MOX';

    if ($('serviceDialogTitle')) $('serviceDialogTitle').innerHTML = serviceNameHtml(service.name);
    if ($('summaryServiceName')) $('summaryServiceName').textContent = service.name;
    if ($('dialogCategory')) $('dialogCategory').textContent = categoryName;
    if ($('dialogDescription')) $('dialogDescription').textContent = service.description || '';

    const premBadge = $('servicePremiumBadge');
    if (premBadge) {
      premBadge.hidden = !service.badge;
      premBadge.textContent = service.badge || '';
    }
    if ($('serviceDialogBanner')) $('serviceDialogBanner').innerHTML = serviceArtHtml(service);

    // Service terms/notes
    const notesContainer = $('serviceNotes');
    if (notesContainer) {
      notesContainer.hidden = !service.notes || service.notes.length === 0;
      notesContainer.innerHTML = '<details><summary><i data-icon="shield-check"></i><span>تفاصيل وشروط الخدمة</span></summary><ul>' + (service.notes || []).map(n => `<li>${esc(n)}</li>`).join('') + '</ul></details>';
    }

    // Features, activation steps and questions, for services that carry a guide
    const guideContainer = $('serviceGuide');
    if (guideContainer) {
      const blocks = window.MoxGuide.sections(service.guide, icon);
      guideContainer.hidden = !blocks.length;
      guideContainer.innerHTML = !blocks.length ? '' : `
        <a class="mx-guide-wa" id="guideWhatsApp" target="_blank" rel="noopener">${icon('message-circle')}<span>${service.guide.askFirst ? 'اسأل عن التفعيل قبل الدفع' : 'اسأل على واتساب عن العرض ده'}</span></a>
        ${blocks.map(block => `<details data-guide="${block.id}"><summary>${icon(block.icon)}<span>${block.title}</span></summary>${block.html}</details>`).join('')}`;
    }

    // Plan selector groups
    const planGroupsContainer = $('planGroups');
    if (planGroupsContainer) {
      const { groupOf, hints, layout } = window.MoxOffers;
      const value = hints(service.plans);
      if (service.guide) guideHints(service, value);
      const groups = [...new Set(service.plans.map(groupOf))];
      planGroupsContainer.innerHTML = service.plans.length ? groups.map(group => {
        const groupPlans = service.plans.filter(p => groupOf(p) === group);
        return `
          <fieldset class="plan-group" data-group="${esc(group)}">
            <legend class="sr-only">${esc(group)}</legend>
            <div class="mx-plans" data-layout="${layout(groupPlans)}">${groupPlans.map(p => planOptionHtml(service, p, value.get(p.id))).join('')}</div>
          </fieldset>`;
      }).join('') : `
        <div class="mx-quote-notice"><i data-icon="messages-square"></i><span>السعر على حسب طلبك. اكتب التفاصيل وابعتها على واتساب، وهنرد عليك بالسعر قبل أي تحويل.</span></div>`;
    }

    // On-demand quote inputs
    if ($('quoteDetails')) $('quoteDetails').value = '';
    if ($('customerAccount')) $('customerAccount').value = '';
    if ($('orderNote')) $('orderNote').value = '';
    if ($('transferNumber')) $('transferNumber').value = '';

    // Render dynamic enabled payment methods
    dialogSelectedPaymentId = renderPaymentMethodsList($('dialogPaymentMethods'), dialogSelectedPaymentId, 'dialog-payment');

    MoxCheckout.open(service, data.settings, syncCustomerAccount);
    window.MoxCare?.openService(service);
    updateSelectedPlan();
    if (window.Icons && typeof window.Icons.hydrate === 'function') {
      window.Icons.hydrate();
    }
    $('serviceDialog').showModal();
    $('serviceOrderScroll')?.scrollTo({ top: 0, behavior: 'instant' });
    if (!adminOpen) window.MoxAnalytics?.viewService(service);
  }

  $('serviceDialog')?.addEventListener('click', event => {
    if (event.target === $('serviceDialog')) { closeDialog('serviceDialog'); return; }
    const jump = event.target.closest('[data-checkout-jump]');
    const target = jump && $(jump.dataset.checkoutJump);
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    target.focus({ preventScroll: true });
  });

  function serviceArtHtml(service) {
    const src = service.mobileImage || service.image || window.MoxServiceArt?.mobile(service.id);
    return src ? `<img src="${esc(src)}" alt="" decoding="async">` : `<span class="fallback-icon">${icon(service.icon)}</span>`;
  }

  // Guided services compare every duration by its exact monthly average.
  function guideHints(service, value) {
    const best = window.MoxGuide.bestPlan(service.plans);
    for (const plan of service.plans) {
      const average = window.MoxGuide.averageText(plan);
      if (average) value.set(plan.id, { ...value.get(plan.id), average, best: plan === best, bestLabel: 'الأكثر توفيرًا' });
    }
  }

  function planOptionHtml(service, p, hint = {}) {
    const discount = hasPlanDiscount(service, p) ? Math.round(p.originalPrice - p.price) : 0;
    const selected = selectedPlan === p.id;
    const details = [
      hint.average ? `<span>${esc(hint.average)}</span>` : hint.perMonth ? `<span>${money(Math.round(hint.perMonth))} ج.م في الشهر</span>` : '',
      discount ? `<span class="mx-save">وفّر ${money(discount)} ج.م</span>` : '',
      !discount && hint.saveAmount ? `<span class="mx-save">وفّر ${money(hint.saveAmount)} ج.م</span>` : '',
      !discount && hint.savePct ? `<span class="mx-save" data-save-pct>وفّر ${hint.savePct}%</span>` : '',
      p.note ? `<span class="plan-note">${esc(p.note)}</span>` : '',
      p.available ? '' : '<span class="plan-note out-of-stock">غير متاح حاليًا</span>'
    ].join('');
    return `
      <label class="plan-option ${selected ? 'selected' : ''} ${hint.best ? 'is-best' : ''}" data-plan-id="${esc(p.id)}">
        <input type="radio" name="customer-plan" value="${esc(p.id)}" ${selected ? 'checked' : ''} ${p.available ? '' : 'disabled'}>
        ${hint.best ? `<span class="mx-best">${esc(hint.bestLabel || 'أوفر قيمة')}</span>` : ''}
        <span class="mx-check" aria-hidden="true">${icon('check')}</span>
        <span class="plan-label">${window.MoxOffers.textHtml(p.label)}</span>
        <span class="mx-plan-info">${details}</span>
        <span class="plan-price">${discount ? `<del><bdi>${money(p.originalPrice)}</bdi></del>` : ''}<strong><bdi>${money(p.price)}</bdi></strong> <small>ج.م</small></span>
      </label>`;
  }

  function updateSelectedPlan() {
    const service = MoxCheckout.active?.id === selectedService ? MoxCheckout.active : viewData().services.find(s => s.id === selectedService);
    if (!service) return;

    const plan = service.plans.find(p => p.id === selectedPlan && p.available);
    const planName = plan
      ? plan.label
      : (service.plans.length ? 'اختار العرض المناسب' : 'سعر حسب مواصفات طلبك');
    const priceText = plan ? `${money(plan.price)} جنيه` : (service.plans.length ? '0 جنيه' : 'حسب الطلب');

    // Update Dialog footer labels
    if ($('selectedPlanLabel')) $('selectedPlanLabel').textContent = planName;
    if ($('summaryPlanLabel')) $('summaryPlanLabel').textContent = planName;
    if ($('selectedPrice')) $('selectedPrice').textContent = priceText;
    if ($('footerDisplayPrice')) $('footerDisplayPrice').textContent = priceText;
    if ($('reviewServiceArt')) $('reviewServiceArt').innerHTML = serviceArtHtml(service);
    if ($('guideWhatsApp')) $('guideWhatsApp').href = window.MoxGuide.whatsappUrl(service, plan, viewData().settings);

    // Discount code on the review step
    const promoCode = window.MoxPromo?.refresh($('servicePromoBox'), viewData().settings, plan?.price || 0);
    const promoDiscount = promoCode && plan ? window.MoxPromo.discountFor(promoCode, plan.price) : 0;
    if ($('servicePromoRow')) $('servicePromoRow').hidden = !promoDiscount;
    if (promoDiscount && $('servicePromoTotal')) $('servicePromoTotal').textContent = `${money(plan.price - promoDiscount)} جنيه`;
    if (promoDiscount && $('footerDisplayPrice')) $('footerDisplayPrice').textContent = `${money(plan.price - promoDiscount)} جنيه`;

    // Update discounts & savings badges
    const origPriceEl = $('selectedOriginalPrice');
    const savingsBadgeEl = $('summarySavingsBadge');
    if (hasPlanDiscount(service, plan)) {
      const diff = Math.round(plan.originalPrice - plan.price);
      if (origPriceEl) {
        origPriceEl.hidden = false;
        origPriceEl.textContent = `${money(plan.originalPrice)} ج.م`;
      }
      if (savingsBadgeEl) {
        savingsBadgeEl.hidden = false;
        savingsBadgeEl.textContent = `وفّرت ${diff} ج.م`;
      }
    } else {
      if (origPriceEl) origPriceEl.hidden = true;
      if (savingsBadgeEl) savingsBadgeEl.hidden = true;
    }

    // Disable buttons if service is marked unavailable or service has plans but no available plan is selected
    const isUnavailable = service.available === false || service.status === 'unavailable';
    const isDisabled = isUnavailable || (service.plans.length > 0 && !plan);
    if ($('orderButton')) $('orderButton').disabled = isDisabled;
    if ($('addToCartBtn')) {
      $('addToCartBtn').disabled = isDisabled;
      $('addToCartBtn').hidden = isUnavailable;
    }
  }

  window.MoxPromo?.mount($('servicePromoBox'), () => viewData().settings, () => {
    const service = viewData().services.find(s => s.id === selectedService);
    return service?.plans.find(p => p.id === selectedPlan)?.price || 0;
  }, () => updateSelectedPlan());
  window.MoxPromo?.mount($('cartPromoBox'), () => viewData().settings, () => {
    const data = viewData();
    return getCartItems().reduce((sum, it) => {
      const plan = data.services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s))?.plans.find(p => p.id === it.planId && p.available);
      return sum + (plan?.price || 0) * (it.quantity || 1);
    }, 0);
  }, () => renderCart());

  $('planGroups')?.addEventListener('change', event => {
    if (event.target.name === 'customer-plan') {
      selectedPlan = event.target.value;
      $('planGroups').querySelectorAll('.plan-option').forEach(opt => {
        const inp = opt.querySelector('input');
        opt.classList.toggle('selected', inp?.checked);
      });
      updateSelectedPlan();
    }
  });

  function syncCustomerAccount() {
    const service = window.MoxCheckout.active;
    if (!service) return;
    $('customerAccount').value = MoxCheckout.format(service, MoxCheckout.values($('fulfillmentFields')));
  }

  // --- Receipt Image Processing & Upload Helper ---
  function initReceiptUpload(dropzoneEl, fileInputEl, previewCardEl, previewImgEl, nameEl, sizeEl, removeBtnEl, changeBtnEl, onFileCompressed, onFileRemoved) {
    if (!dropzoneEl || !fileInputEl) return;

    dropzoneEl.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      fileInputEl.click();
    });

    ['dragenter', 'dragover'].forEach(evName => {
      dropzoneEl.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.add('drag-over');
      });
    });

    ['dragleave', 'drop'].forEach(evName => {
      dropzoneEl.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.remove('drag-over');
      });
    });

    dropzoneEl.addEventListener('drop', e => {
      const dt = e.dataTransfer;
      const file = dt?.files?.[0];
      if (file) handleFile(file);
    });

    fileInputEl.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    });

    changeBtnEl?.addEventListener('click', () => {
      fileInputEl.click();
    });

    removeBtnEl?.addEventListener('click', () => {
      fileInputEl.value = '';
      if (previewCardEl) previewCardEl.hidden = true;
      if (dropzoneEl) dropzoneEl.hidden = false;
      if (typeof onFileRemoved === 'function') onFileRemoved();
    });

    async function handleFile(file) {
      const loadingEl = dropzoneEl.querySelector('.dropzone-loading');
      const promptEl = dropzoneEl.querySelector('.dropzone-inner');
      try {
        if (loadingEl) loadingEl.hidden = false;
        if (promptEl) promptEl.hidden = true;

        const result = await MoxImage.compressReceipt(file);
        if (previewImgEl) previewImgEl.src = result.dataUrl;
        if (nameEl) nameEl.textContent = result.fileName;
        if (sizeEl) sizeEl.textContent = `${Math.round(result.compressedSize / 1024)} KB (مضغوطة)`;
        if (previewCardEl) previewCardEl.hidden = false;
        dropzoneEl.hidden = true;

        if (typeof onFileCompressed === 'function') onFileCompressed(result);
        toast('تم فحص وضغط صورة إيصال التحويل بنجاح.');
      } catch (err) {
        toast(err.message || 'حدث خطأ أثناء فحص وضغط صورة الإيصال.');
      } finally {
        if (loadingEl) loadingEl.hidden = true;
        if (promptEl) promptEl.hidden = false;
      }
    }
  }

  function updateOrdersBadgeCount() {
    const badge = $('adminOrdersBadge');
    if (!badge || !ordersCache) return;
    const count = ordersCache.filter(o => (o.status || 'pending') === 'pending').length;
    badge.textContent = count;
    badge.hidden = count === 0;
    badge.setAttribute('aria-label', `${count} طلب مستني رد`);
  }

  function getOrderOptionsFromDialog() {
    syncCustomerAccount();
    const data = viewData();
    const pm = (data.paymentMethods || []).find(m => m.id === dialogSelectedPaymentId && m.enabled) || null;
    return {
      quoteDetails: $('quoteDetails')?.value.trim() || '',
      customerAccount: $('customerAccount')?.value.trim() || '',
      paymentMethod: pm,
      hasTransferred: Boolean($('transferNumber')?.value.trim().length > 0),
      hasReceipt: false,
      receipt: null,
      transferNumber: $('transferNumber')?.value.trim() || '',
      orderNote: $('orderNote')?.value.trim() || ''
    };
  }

  // Instant 1-Click WhatsApp Order
  $('orderButton')?.addEventListener('click', async () => {
    try {
      if (!ensureServiceCurrent()) return;
      const data = viewData();
      const service = data.services.find(s => s.id === selectedService);
      const plan = service?.plans.find(p => p.id === selectedPlan) || null;

      syncCustomerAccount();

      if (!MoxCheckout.ready()) { toast('كمّل البيانات المطلوبة وبعدها ابعت الطلب.'); return; }
      const options = getOrderOptionsFromDialog();
      const orderCode = OrderUtils.generateOrderCode();
      options.orderCode = orderCode;

      // Save order record to MoxOrderStore
      const orderObj = {
        id: orderCode,
        reviewToken: MoxReviews.newToken(),
        serviceIds: [],
        timestamp: Date.now(),
        dateStr: new Date().toLocaleString('ar-EG'),
        type: 'single',
        items: [{
          serviceId: service.id,
          planId: plan?.id || '',
          fulfillment: MoxCheckout.entries(service,MoxCheckout.values($('fulfillmentFields'),false)),
          serviceName: service?.name || '',
          planLabel: plan?.label || options.quoteDetails || 'خدمة حسب الطلب',
          quantity: 1,
          price: plan?.price || 0
        }],
        total: plan?.price || 0,
        paymentMethod: options.paymentMethod ? options.paymentMethod.name + (options.paymentMethod.number ? ` (${options.paymentMethod.number})` : '') : 'فودافون كاش / إنستاباي',
        paymentMethodId: options.paymentMethod?.id || '',
        customerAccount: options.customerAccount,
        transferNumber: options.transferNumber,
        hasReceipt: options.hasReceipt,
        receipt: options.receipt,
        notes: options.orderNote,
        status: 'pending'
      };

      const authUser = window.MoxFirebase?.getCurrentUser?.();
      if (authUser) {
        orderObj.customerEmail = authUser.email || '';
        orderObj.customerName = authUser.displayName || '';
      }

      options.promo = orderPromo(orderObj, data?.settings);
      orderObj.serviceIds = [...new Set(orderObj.items.map(it=>it.serviceId))];
      window.MoxCare?.prepareOrder(orderObj);
      options.trackingUrl = window.MoxCare?.trackingLink(orderObj);
      MoxReviews.remember(orderObj);
      // 1. Validate WhatsApp number exists and is valid
      const storePhone = data?.settings?.whatsapp;
      if (!OrderUtils.isValidWhatsAppNumber(storePhone)) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      // 2. Generate and validate WhatsApp URL synchronously before opening to prevent popup blocking
      let url = '';
      try {
        url = OrderUtils.buildOrderUrl(data, selectedService, selectedPlan, options);
      } catch (_) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }
      notePromo(orderObj, options.promo);

      if (!url || typeof url !== 'string' || !url.startsWith('https://wa.me/')) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      // 3. Save order record to MoxOrderStore / Firebase in the background (prevents gesture expiration)
      (async () => {
        try {
          if (window.MoxFirebase && typeof window.MoxFirebase.createOrder === 'function') {
            const saved = await window.MoxFirebase.createOrder(orderObj);
            if (!saved.cloud) toast('طلبك جاهز في واتساب، لكن لم يتأكد حفظه بالسحابة. احتفظ بكود الطلب.');
          } else {
            await MoxOrderStore.saveOrder(orderObj);
          }
          updateOrdersBadgeCount();
        } catch (_) {}
      })();

      // 4. Open WhatsApp immediately with 1-click
      const opened = OrderUtils.openWhatsApp(url);
      if (opened) window.MoxCare?.whatsappOpened(orderObj);
      if (opened) window.MoxAnalytics?.purchase(orderObj);
      if (opened && options.promo) window.MoxPromo?.clear();
      if (!opened) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      closeDialog('serviceDialog');
      toast(`تم تجهيز طلبك ${orderCode}. جاري فتح واتساب...`);
    } catch (error) {
      console.error('Order error:', error);
      toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
    }
  });

  // Copy Single Order Details
  $('copyOrderButton')?.addEventListener('click', async () => {
    if (!ensureServiceCurrent()) return;
    try {
      const data = viewData();
      const service = data.services.find(s => s.id === selectedService);
      if (!service) return;
      const plan = service.plans.find(p => p.id === selectedPlan) || null;
      const options = getOrderOptionsFromDialog();
      if (plan) options.promo = previewPromo(data.settings, plan.price);
      const text = OrderUtils.buildOrderText(data, service, plan, options);
      const success = await OrderUtils.copyToClipboard(text);
      if (success) {
        toast('تم نسخ تفاصيل الطلب بنجاح. يمكنك لصقها في واتساب الآن.');
      }
    } catch (error) {
      toast(error.message);
    }
  });

  // Share Service Direct Deep Link
  $('shareServiceBtn')?.addEventListener('click', async () => {
    if (!selectedService) return;
    const url = `${location.origin}${location.pathname}#service/${selectedService}${selectedPlan ? '/' + selectedPlan : ''}`;
    const success = await OrderUtils.copyToClipboard(url);
    if (success) {
      toast('تم نسخ رابط الخدمة المباشر بنجاح 🔗');
    } else {
      toast(`رابط الخدمة: ${url}`);
    }
  });

  // --- Multi-Item Cart Manager (سلة الطلبات المجمعة) ---
  const CART_STORAGE_KEY = 'mox.cart.v1';

  function getCartItems() {
    try {
      const raw = storageGet(CART_STORAGE_KEY);
      const list = JSON.parse(raw || '[]');
      const data = viewData();
      return (Array.isArray(list) ? list : []).filter(item => {
        if (!item || typeof item !== 'object') return false;
        const service = data.services.find(s => s.visible && s.id === item.serviceId);
        return OrderUtils.isAvailable(service) && (!service.plans.length || service.plans.some(p => p.id === item.planId && p.available));
      }).map(item => ({ ...item, quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity)) || 1)) }));
    } catch (_) {
      return [];
    }
  }

  function saveCartItems(items) {
    storageSet(CART_STORAGE_KEY, JSON.stringify(items));
    renderCart();
  }

  function addToCart(serviceId, planId, quantity = 1) {
    const data = viewData();
    const service = data.services.find(s => s.id === serviceId && s.visible);
    if (!service) {
      toast('الخدمة غير متوفرة حاليًا.');
      return;
    }

    const plan = service.plans.find(p => p.id === planId && p.available);
    if (!plan && service.plans.length > 0) {
      toast('يرجى اختيار عرض متاح أولًا.');
      return;
    }

    const items = getCartItems();
    const fields = MoxCheckout.active?.id === serviceId ? MoxCheckout.values($('fulfillmentFields'), false) : {};
    items.push({ lineId: OrderUtils.generateOrderCode(), serviceId, planId: plan?.id || null, quantity: Math.max(1, quantity), fields, quoteDetails: $('quoteDetails')?.value.trim() || '', addedAt: Date.now() });

    saveCartItems(items);
    toast(`تمت إضافة "${plan ? plan.label : service.name}" إلى سلة الطلبات 🛒`);
  }

  function removeFromCart(index) {
    const items = getCartItems();
    if (index >= 0 && index < items.length) {
      items.splice(index, 1);
      saveCartItems(items);
      toast('تمت إزالة المنتج من السلة.');
    }
  }

  function updateCartQuantity(index, delta) {
    const items = getCartItems();
    if (index >= 0 && index < items.length) {
      const newQty = (items[index].quantity || 1) + delta;
      if (newQty <= 0) {
        removeFromCart(index);
      } else {
        items[index].quantity = Math.min(99, newQty);
        saveCartItems(items);
      }
    }
  }

  function clearCart() {
    saveCartItems([]);
    toast('تم تفريغ سلة الطلبات.');
  }

  let cartOpener = null;
  let previousOverflow = '';
  const cartInertNodes = new Map();
  function openCart() {
    if ($('cartDrawer')?.hidden) {
      cartOpener = document.activeElement;
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.querySelectorAll('body > header, body > main, body > footer, body > nav, body > section, .announcement, .floating-contact').forEach(el => {
        cartInertNodes.set(el, el.inert); el.inert = true;
      });
    }
    if ($('cartDrawer')) $('cartDrawer').hidden = false;
    if ($('cartBackdrop')) $('cartBackdrop').hidden = false;
    renderCart();
    $('closeCartBtn')?.focus();
  }

  function closeCart() {
    MoxCheckout.stopAudio();
    document.body.style.overflow = previousOverflow;
    cartInertNodes.forEach((value, el) => { el.inert = value; });
    cartInertNodes.clear();
    if (cartOpener?.isConnected) cartOpener.focus({ preventScroll: true });
    if ($('cartDrawer')) $('cartDrawer').hidden = true;
    if ($('cartBackdrop')) $('cartBackdrop').hidden = true;
  }

  document.addEventListener('keydown', event => {
    if (!$('cartDrawer') || $('cartDrawer').hidden || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') { event.preventDefault(); closeCart(); }
    if (event.key !== 'Tab') return;
    const nodes = [...$('cartDrawer').querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(el => el.getClientRects().length);
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (!$('cartDrawer').contains(document.activeElement)) { event.preventDefault(); first?.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });

  function renderCart() {
    const data = viewData();
    const rawItems = getCartItems();

    // Map cart items against active catalog
    const validItems = [];
    rawItems.forEach(it => {
      const srv = data.services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s));
      if (srv) {
        const pln = srv.plans.find(p => p.id === it.planId && p.available);
        if (pln || srv.plans.length === 0) {
          validItems.push({
            ...it,
            service: srv,
            plan: pln || { id: null, label: it.quoteDetails || 'خدمة حسب الطلب', price: 0 }
          });
        }
      }
    });

    const totalCount = validItems.reduce((acc, it) => acc + (it.quantity || 1), 0);
    const grandTotal = validItems.reduce((acc, it) => acc + ((it.plan?.price || 0) * (it.quantity || 1)), 0);

    // Update Badges
    const countBadges = [$('cartCountBadge'), $('mobileCartBadge')];
    countBadges.forEach(badge => {
      if (badge) {
        badge.textContent = totalCount;
        badge.hidden = totalCount === 0;
      }
    });

    if ($('cartItemsCount')) $('cartItemsCount').textContent = totalCount;
    const cartPromoCode = window.MoxPromo?.refresh($('cartPromoBox'), data.settings, grandTotal);
    const cartDiscount = cartPromoCode ? window.MoxPromo.discountFor(cartPromoCode, grandTotal) : 0;
    if ($('cartGrandTotal')) $('cartGrandTotal').textContent = `${cartDiscount ? `${money(grandTotal - cartDiscount)} ج.م بعد خصم ${money(cartDiscount)}` : `${money(grandTotal)} ج.م`}${validItems.some(it => !it.service.plans.length) ? ' + خدمات تحتاج تسعيرًا' : ''}`;

    const emptyEl = $('cartEmptyState');
    const footerEl = $('cartFooter');
    const listEl = $('cartItemsList');
    const stepperBar = $('checkoutStepperBar');

    if (validItems.length === 0) {
      currentCheckoutStep = 1;
      if (emptyEl) emptyEl.hidden = false;
      if (footerEl) footerEl.hidden = true;
      if (stepperBar) stepperBar.hidden = true;
      if (listEl) listEl.innerHTML = '';
      for (let s = 1; s <= 3; s++) {
        const panel = $(`checkoutStep${s}`);
        if (panel) panel.hidden = s !== 1;
      }
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (footerEl) footerEl.hidden = false;
    if (stepperBar) stepperBar.hidden = false;

    if (listEl) {
      listEl.innerHTML = validItems.map((item, idx) => {
        const itemTotal = (item.plan.price || 0) * item.quantity;
        return `
          <div class="cart-item-card">
            <div class="cart-item-info">
              <div class="cart-item-title">${esc(item.service.name)}</div>
              <div class="cart-item-plan">${esc(item.plan.label)}</div>
              <div class="cart-item-price">${item.service.plans.length ? money(itemTotal)+' ج.م' : 'السعر يُحدد في المحادثة'} <small style="color:var(--muted);font-weight:normal;">الكمية: ${item.quantity} لنفس الحساب</small></div>
            </div>
            <div class="cart-item-controls">
              <button type="button" class="cart-qty-btn" data-cart-action="dec" data-cart-index="${idx}" aria-label="تقليل الكمية">−</button>
              <span class="cart-qty-val">${item.quantity}</span>
              <button type="button" class="cart-qty-btn" data-cart-action="inc" data-cart-index="${idx}" aria-label="زيادة الكمية">+</button>
              <button type="button" class="cart-item-remove" data-cart-action="remove" data-cart-index="${idx}" aria-label="حذف">${icon('trash-2')}</button>
            </div>
          </div>
        `;
      }).join('');
    }

    renderCartFulfillment();
    setCheckoutStep(currentCheckoutStep);
  }

  let currentCheckoutStep = 1;
  function renderCartFulfillment() {
    const host = $('cartFulfillmentFields'); host.replaceChildren();
    getCartItems().forEach((item, i) => {
      const service = viewData().services.find(s=>s.id===item.serviceId);
      const block = document.createElement('fieldset'); block.dataset.cartLine = String(i);
      const legend = document.createElement('legend'); legend.textContent = (i+1)+'. '+service.name+' — '+(service.plans.find(p=>p.id===item.planId)?.label || 'حسب الطلب');
      const inputs = document.createElement('div'); MoxCheckout.renderFields(inputs, service, item.fields || {}, 'cart-'+i);
      block.append(legend, inputs); host.append(block);
      inputs.addEventListener('input', () => {
        const items = getCartItems(); if (!items[i]) return;
        items[i].fields = MoxCheckout.values(inputs, false);
        storageSet(CART_STORAGE_KEY, JSON.stringify(items)); $('cartReviewConfirmed').checked = false;
      });
    });
  }
  function validateCart() { return MoxCheckout.validate($('cartFulfillmentFields')); }
  function setCheckoutStep(step) {
    currentCheckoutStep = getCartItems().length ? Math.max(1, Math.min(3, step)) : 1;
    $('cartDrawer').dataset.step=String(currentCheckoutStep);
    window.MoxCare?.event('cart_step', '', String(currentCheckoutStep));
    for (let s=1;s<=3;s++) {
      $('checkoutStep'+s).hidden = s !== currentCheckoutStep;
      $('stepIndicator'+s)?.classList.toggle('active',s===currentCheckoutStep);
      $('stepIndicator'+s)?.setAttribute('aria-current',s===currentCheckoutStep?'step':'false');
    }
    $('stepperProgressFill').style.width = (currentCheckoutStep/3*100)+'%';
    $('cartPrevStepBtn').hidden = currentCheckoutStep===1;
    $('cartNextStepBtn').hidden = currentCheckoutStep===3;
    $('cartNextStepBtn').querySelector('span').textContent = 'التالي';
    $('cartSubmitOrderBtn').hidden = currentCheckoutStep!==3;
    $('cartSubActions').hidden = currentCheckoutStep===2;
    $('clearCartBtn').hidden = currentCheckoutStep!==1;
    if (currentCheckoutStep===3) {
      $('checkoutStep4').hidden = false;
      cartSelectedPaymentId = renderPaymentMethodsList($('cartPaymentMethods'),cartSelectedPaymentId,'cart-payment');
      renderInvoiceSummary(); $('cartReviewConfirmed').checked=false;
      cartReviewVersion = orderVersion();
    }
    MoxCheckout.stopAudio();
    MoxCheckout.audioButton($('cartListen'),viewData().settings.stepAudio?.[currentCheckoutStep-1]);
    $('cartBody').scrollTop=0;
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-cart-review-edit]');
    if(button&&currentCheckoutStep===3)setCheckoutStep(Number(button.dataset.cartReviewEdit));
  });

  function renderInvoiceSummary() {
    const data = viewData();
    const rawItems = getCartItems();
    const validItems = [];
    rawItems.forEach(it => {
      const srv = data.services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s));
      if (srv) {
        const pln = srv.plans.find(p => p.id === it.planId && p.available);
        if (pln || srv.plans.length === 0) {
          validItems.push({
            ...it,
            service: srv,
            plan: pln || { id: null, label: it.quoteDetails || 'خدمة حسب الطلب', price: 0 },
            quantity: it.quantity || 1
          });
        }
      }
    });

    const grandTotal = validItems.reduce((acc, it) => acc + ((it.plan?.price || 0) * it.quantity), 0);
    const pm = (data.paymentMethods || []).find(m => m.id === cartSelectedPaymentId && m.enabled);

    if ($('invoiceOrderCode')) {
      if (!$('invoiceOrderCode').dataset.code) {
        $('invoiceOrderCode').dataset.code = OrderUtils.generateOrderCode();
      }
      $('invoiceOrderCode').textContent = $('invoiceOrderCode').dataset.code;
    }

    if ($('invoiceDate')) {
      $('invoiceDate').textContent = new Date().toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    if ($('invoiceItemsSummary')) {
      $('invoiceItemsSummary').innerHTML = validItems.map(it => `
        <div class="invoice-item-row">
          <div class="invoice-item-art" aria-hidden="true">${it.service.image?`<img src="${esc(it.service.image)}" alt="" loading="lazy">`:(window.MoxMobileUI?.artwork(it.service)||'')}</div>
          <div class="invoice-item-name">
            <strong>${esc(it.service.name)}</strong><pre dir="auto">${esc(MoxCheckout.format(it.service,it.fields || {},true))}</pre>
            <span>${esc(it.plan.label)} (${it.quantity} × ${money(it.plan.price)} ج.م)</span>
          </div>
          <span class="invoice-item-price">${it.service.plans.length ? money((it.plan.price || 0) * it.quantity)+' ج.م' : 'يحتاج تسعيرًا'}</span>
        </div>
      `).join('');
    }

    if ($('invoicePaymentName')) {
      $('invoicePaymentName').textContent = pm ? pm.name + (pm.number ? ` (${pm.number})` : '') : 'فودافون كاش / إنستاباي';
    }

    const accVal = $('cartCustomerAccount')?.value.trim();
    if ($('invoiceAccountRow')) {
      $('invoiceAccountRow').hidden = !accVal;
      if ($('invoiceAccountVal')) $('invoiceAccountVal').textContent = accVal || '';
    }

    if ($('invoiceReceiptStatus')) {
      $('invoiceReceiptStatus').className = 'status-pill active-pill';
      $('invoiceReceiptStatus').textContent = 'يُرسل في شات واتساب 💬';
    }

    if ($('invoiceTotalAmount')) {
      $('invoiceTotalAmount').textContent = `${money(grandTotal)} ج.م${validItems.some(it => !it.service.plans.length) ? ' + خدمات تحتاج تسعيرًا' : ''}`;
    }
  }

  $('cartNextStepBtn')?.addEventListener('click', () => {
    if (!getCartItems().length) return;
    if (currentCheckoutStep===2 && !validateCart()) return;
    setCheckoutStep(currentCheckoutStep+1);
  });
  $('cartPrevStepBtn')?.addEventListener('click', () => setCheckoutStep(currentCheckoutStep-1));
  $('checkoutStepperBar')?.addEventListener('click', event => {
    const target=Number(event.target.closest('[data-step]')?.dataset.step);
    if (!target) return;
    if (target===3 && !validateCart()) {setCheckoutStep(2); validateCart(); return;}
    setCheckoutStep(target);
  });

  // Add to Cart from Service Dialog
  $('addToCartBtn')?.addEventListener('click', () => {
    if (!ensureServiceCurrent()) return;
    // The cart asks for each item's details itself, so a chosen offer is enough here.
    if (!selectedService || (!selectedPlan && !MoxCheckout.ready())) return;
    addToCart(selectedService, selectedPlan, 1);
    closeDialog('serviceDialog');
    currentCheckoutStep = 1;
    openCart();
  });

  // Cart Drawer Triggers
  $('headerCartBtn')?.addEventListener('click', () => {
    currentCheckoutStep = 1;
    openCart();
  });
  $('mobileCartBtn')?.addEventListener('click', () => {
    currentCheckoutStep = 1;
    openCart();
  });
  $('closeCartBtn')?.addEventListener('click', closeCart);
  $('cartBackdrop')?.addEventListener('click', closeCart);
  $('cartBrowseBtn')?.addEventListener('click', () => {
    closeCart();
    location.hash = '#catalog';
  });

  // Cart Items List Actions (Delegation)
  $('cartItemsList')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-cart-action]');
    if (!btn) return;
    const action = btn.dataset.cartAction;
    const idx = Number(btn.dataset.cartIndex);
    if (action === 'inc') updateCartQuantity(idx, 1);
    else if (action === 'dec') updateCartQuantity(idx, -1);
    else if (action === 'remove') removeFromCart(idx);
    const next = $('cartItemsList').querySelector(`[data-cart-action="${action}"][data-cart-index="${idx}"]`) || $('closeCartBtn');
    next?.focus({ preventScroll: true });
  });

  // Cart WhatsApp Order Final Submission
  $('cartSubmitOrderBtn')?.addEventListener('click', async () => {
    try {
      if (cartReviewVersion !== orderVersion()) {
        renderCart();
        setCheckoutStep(1);
        $('cartReviewConfirmed').checked = false;
        toast('اتحدثت الأسعار أو الإتاحة. راجع السلة من جديد قبل تأكيد الطلب.');
        return;
      }
      if (!validateCart()) {setCheckoutStep(2); validateCart(); return;}
      if (!$('cartReviewConfirmed').checked) {toast('راجع بيانات كل عنصر وأكد المراجعة.'); return;}
      const data = viewData();
      const rawItems = getCartItems();
      const validItems = [];

      rawItems.forEach(it => {
        const srv = data.services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s));
        if (srv) {
          const pln = srv.plans.find(p => p.id === it.planId && p.available);
          if (pln || srv.plans.length === 0) {
            validItems.push({
              ...it,
              service: srv,
              plan: pln || { id: null, label: it.quoteDetails || 'خدمة حسب الطلب', price: 0 },
              quantity: it.quantity || 1
            });
          }
        }
      });

      if (validItems.length === 0) {
        toast('سلة الطلبات فارغة.');
        return;
      }

      const grandTotal = validItems.reduce((acc, it) => acc + ((it.plan?.price || 0) * it.quantity), 0);
      const pm = (data.paymentMethods || []).find(m => m.id === cartSelectedPaymentId && m.enabled) || null;
      const orderCode = $('invoiceOrderCode')?.dataset.code || OrderUtils.generateOrderCode();

      // Save Order Record into MoxOrderStore
      const orderObj = {
        id: orderCode,
        reviewToken: MoxReviews.newToken(),
        serviceIds: [],
        timestamp: Date.now(),
        dateStr: new Date().toLocaleString('ar-EG'),
        type: 'cart',
        items: validItems.map(it => ({
          serviceId: it.service.id,
          planId: it.plan.id || '',
          fulfillment: MoxCheckout.entries(it.service,it.fields || {}),
          serviceName: it.service.name,
          planLabel: it.plan.label,
          quantity: it.quantity,
          price: it.plan.price
        })),
        total: grandTotal,
        paymentMethod: pm ? pm.name + (pm.number ? ` (${pm.number})` : '') : 'فودافون كاش / إنستاباي',
        paymentMethodId: pm?.id || '',
        customerAccount: $('cartCustomerAccount')?.value.trim() || '',
        customerPhone: $('cartCustomerPhone')?.value.trim() || '',
        transferNumber: $('cartTransferNumber')?.value.trim() || '',
        hasReceipt: false,
        receipt: null,
        notes: $('cartOrderNote')?.value.trim() || '',
        status: 'pending'
      };

      const authUserCart = window.MoxFirebase?.getCurrentUser?.();
      if (authUserCart) {
        orderObj.customerEmail = authUserCart.email || '';
        orderObj.customerName = authUserCart.displayName || '';
      }

      const cartPromo = orderPromo(orderObj, data?.settings);
      orderObj.serviceIds = [...new Set(orderObj.items.map(it=>it.serviceId))];
      window.MoxCare?.prepareOrder(orderObj);
      MoxReviews.remember(orderObj);
      // 1. Validate WhatsApp number exists and is valid
      const storePhone = data?.settings?.whatsapp;
      if (!OrderUtils.isValidWhatsAppNumber(storePhone)) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      // Build WhatsApp URL options
      const options = {
        customerAccount: orderObj.customerAccount,
        paymentMethod: pm,
        transferNumber: orderObj.transferNumber,
        hasReceipt: orderObj.hasReceipt,
        orderNote: orderObj.notes,
        orderCode: orderCode,
        trackingUrl: window.MoxCare?.trackingLink(orderObj),
        promo: cartPromo
      };

      // 2. Generate & validate WhatsApp URL synchronously before opening to prevent popup blocking
      let url = '';
      try {
        url = OrderUtils.buildCartOrderUrl(data, validItems, options);
      } catch (_) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }
      notePromo(orderObj, cartPromo);

      if (!url || typeof url !== 'string' || !url.startsWith('https://wa.me/')) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      // 3. Save order record to MoxOrderStore / Firebase in the background (prevents gesture expiration)
      (async () => {
        try {
          if (window.MoxFirebase && typeof window.MoxFirebase.createOrder === 'function') {
            const saved = await window.MoxFirebase.createOrder(orderObj);
            if (!saved.cloud) toast('طلبك جاهز في واتساب، لكن لم يتأكد حفظه بالسحابة. احتفظ بكود الطلب.');
          } else {
            await MoxOrderStore.saveOrder(orderObj);
          }
          updateOrdersBadgeCount();
        } catch (_) {}
      })();

      // 4. Open WhatsApp immediately with 1-click
      const opened = OrderUtils.openWhatsApp(url);
      if (!opened) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }

      // Clear cart, reset stepper, close drawer
      window.MoxCare?.whatsappOpened(orderObj);
      window.MoxAnalytics?.purchase(orderObj);
      if (cartPromo) window.MoxPromo?.clear();
      saveCartItems([]);
      currentCheckoutStep = 1;
      if ($('invoiceOrderCode')) $('invoiceOrderCode').dataset.code = '';
      closeCart();
      toast(`تم تجهيز طلبك ${orderCode}. جاري فتح واتساب...`);
    } catch (err) {
      console.error('Cart WhatsApp error:', err);
      toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
    }
  });

  // Cart Copy Order Details
  $('cartCopySummaryBtn')?.addEventListener('click', async () => {
    try {
      const data = viewData();
      const rawItems = getCartItems();
      const validItems = [];

      rawItems.forEach(it => {
        const srv = data.services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s));
        if (srv) {
          const pln = srv.plans.find(p => p.id === it.planId && p.available);
          if (pln || srv.plans.length === 0) {
            validItems.push({
              ...it,
              service: srv,
              plan: pln || { id: null, label: it.quoteDetails || 'خدمة حسب الطلب', price: 0 },
              quantity: it.quantity || 1
            });
          }
        }
      });

      if (validItems.length === 0) {
        toast('سلة الطلبات فارغة.');
        return;
      }

      const pm = (data.paymentMethods || []).find(m => m.id === cartSelectedPaymentId && m.enabled) || null;
      const options = {
        customerAccount: $('cartCustomerAccount')?.value.trim() || '',
        paymentMethod: pm,
        transferNumber: $('cartTransferNumber')?.value.trim() || '',
        hasReceipt: false,
        orderNote: $('cartOrderNote')?.value.trim() || '',
        orderCode: $('invoiceOrderCode')?.dataset.code || OrderUtils.generateOrderCode()
      };
      options.promo = previewPromo(data.settings, validItems.reduce((sum, it) => sum + (it.plan?.price || 0) * (it.quantity || 1), 0));

      const text = OrderUtils.buildCartOrderText(data, validItems, options);
      const success = await OrderUtils.copyToClipboard(text);
      if (success) {
        toast('تم نسخ تفاصيل سلة الطلبات للحافظة بنجاح.');
      }
    } catch (err) {
      toast(err.message);
    }
  });

  // Clear Cart Button
  $('clearCartBtn')?.addEventListener('click', async () => {
    if (await confirmAction('تفريغ السلة؟', 'هل أنت متأكد من حذف جميع العناصر من سلة الطلبات؟', 'تفريغ السلة')) {
      clearCart();
    }
  });

  function contact() {
    try {
      const data = viewData();
      const phone = OrderUtils.cleanWhatsAppNumber(data?.settings?.whatsapp);
      if (!OrderUtils.isValidWhatsAppNumber(phone)) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
        return;
      }
      const storeName = data?.settings?.storeName || 'MOX STORE';
      const text = `أهلًا ${storeName}، عايز أطلب خدمة وهبعتلكم التفاصيل هنا.`.normalize('NFC');
      const url = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
      const opened = OrderUtils.openWhatsApp(url);
      if (!opened) {
        toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
      }
    } catch (_) {
      toast('تعذر فتح واتساب، يرجى المحاولة مرة أخرى.');
    }
  }

  // --- Routing & Admin View Switching ---
  let adminScriptPromise = null;
  /** Visitors get a smaller stylesheet; the admin swaps in the complete one, in the same rule order. */
  function loadAdminStyles() {
    const current = $('storeStyles');
    if (!current || current.dataset.full) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = './assets/store.bundle.css'; link.dataset.full = '1';
      link.onload = () => { current.remove(); link.id = 'storeStyles'; resolve(); };
      link.onerror = () => { link.remove(); reject(new Error('تعذر تحميل تصميم لوحة الإدارة')); };
      current.after(link);
    });
  }
  async function loadAdminAssets() {
    await loadAdminStyles();
    for (const src of ['./js/draft.js', './js/design-admin.js', './js/texts-admin.js']) {
      if (document.querySelector('script[data-admin-src="'+src+'"]')) continue;
      await new Promise((resolve,reject) => {
        const script = document.createElement('script'); script.dataset.adminSrc=src; script.src=src;
        script.onload=resolve; script.onerror=()=>{script.remove();reject(new Error('تعذر تحميل أدوات الإدارة'));};
        document.head.append(script);
      });
    }
  }
  function loadAdminScript() {
    if (window.MoxAdmin) return Promise.resolve(window.MoxAdmin);
    if (adminScriptPromise) return adminScriptPromise;
    adminScriptPromise = loadAdminAssets().then(() => new Promise((resolve, reject) => {
      if (window.MoxAdmin) return resolve(window.MoxAdmin);
      const existing = document.getElementById('mox-admin-script');
      if (existing) {
        if (window.MoxAdmin) return resolve(window.MoxAdmin);
        let attempts = 0;
        const checkTimer = setInterval(() => {
          attempts++;
          if (window.MoxAdmin) {
            clearInterval(checkTimer);
            resolve(window.MoxAdmin);
          } else if (attempts > 50) {
            clearInterval(checkTimer);
            if (window.MoxAdmin) resolve(window.MoxAdmin);
            else reject(new Error('MoxAdmin load timeout'));
          }
        }, 50);
        existing.addEventListener('load', () => {
          clearInterval(checkTimer);
          resolve(window.MoxAdmin);
        });
        existing.addEventListener('error', err => {
          clearInterval(checkTimer);
          adminScriptPromise = null;
          reject(err);
        });
        return;
      }
      const script = document.createElement('script');
      script.id = 'mox-admin-script';
      script.src = './js/admin.js';
      script.async = true;
      script.onload = () => resolve(window.MoxAdmin);
      script.onerror = err => {
        console.error('Failed to load admin module:', err);
        toast('تعذّر تحميل وحدة الإدارة.');
        adminScriptPromise = null;
        reject(err);
      };
      document.body.appendChild(script);
    })).catch(err => { adminScriptPromise = null; throw err; });
    return adminScriptPromise;
  }

  let verifiedAdminEmail = '';
  function isAuthorizedAdmin() {
    const email = String(window.MoxFirebase?.getCurrentUser?.()?.email || '').toLowerCase().trim();
    if (!email) return false;
    return email === verifiedAdminEmail || (Config.ADMIN_EMAILS || []).includes(email);
  }

  function route() {
    const hash = location.hash;
    const requestedAdmin = hash === '#admin' || hash.startsWith('#admin/');

    // STRICT ACCESS GUARD:
    // If not authenticated as admin, NEVER open admin view or workspace
    if (requestedAdmin && !isAuthorizedAdmin()) {
      document.body.classList.remove('admin-mode');
      if ($('storefront')) {
        $('storefront').hidden = false;
        $('storefront').style.removeProperty('display');
      }
      if ($('adminView')) {
        $('adminView').hidden = true;
        $('adminView').style.setProperty('display', 'none', 'important');
      }
      if ($('adminWorkspace')) $('adminWorkspace').hidden = true;
      if ($('adminLogin')) $('adminLogin').hidden = true;
      if ($('headerAdminBtn')) $('headerAdminBtn').hidden = true;
      if ($('navAdminLink')) $('navAdminLink').hidden = true;

      if (location.hash !== '#home' && location.hash !== '#catalog') {
        history.replaceState(null, '', location.pathname + '#catalog');
      }

      toast('لوحة التحكم مخصصة للمدير فقط بعد تسجيل الدخول بحسابه في الموقع.');
      return;
    }

    const isAdmin = requestedAdmin && isAuthorizedAdmin();
    document.querySelectorAll('.mobile-nav a').forEach(link => {
      const active = link.getAttribute('href') === (hash || '#home');
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if ($('storefront')) {
      $('storefront').hidden = isAdmin;
      if (isAdmin) {
        $('storefront').style.setProperty('display', 'none', 'important');
      } else {
        $('storefront').style.removeProperty('display');
      }
    }
    if ($('adminView')) {
      $('adminView').hidden = !isAdmin;
      if (isAdmin) {
        $('adminView').style.setProperty('display', 'block', 'important');
      } else {
        $('adminView').style.setProperty('display', 'none', 'important');
      }
    }
    document.querySelectorAll('.floating-contact').forEach(el => { el.hidden = isAdmin; });
    document.body.classList.toggle('admin-mode', isAdmin);

    if (isAdmin && preview) {
      preview = false;
      document.body.classList.remove('draft-previewing');
      if ($('draftPreviewBar')) $('draftPreviewBar').hidden = true;
      renderStore();
    }

    if (isAdmin) {
      // The admin's own styles and scripts load first; the workspace opens when they are ready.
      if ($('adminLogin')) $('adminLogin').hidden = true;
      loadAdminScript().then(admin => admin?.init?.()).catch(() => { /* loadAdminScript already reports a recoverable error. */ });
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (hash.startsWith('#service/')) {
      // Direct deep link handler (e.g. #service/pubg or #service/pubg/pubg-3)
      const parts = hash.slice('#service/'.length).split('/');
      // Links shared before Gemini became Google AI Pro still open the right service.
      const moved = parts[0] === 'gemini';
      const srvId = moved ? 'google-ai-pro' : parts[0];
      const planId = moved ? null : parts[1] || null;
      if (srvId) {
        setTimeout(() => openService(srvId, planId), 60);
      }
    }
  }

  window.addEventListener('hashchange', route);

  // --- Admin Workspace Session Management ---
  async function startWorkspace(data, newSha, restore = true) {
    baseData = JSON.parse(JSON.stringify(data));
    draft = JSON.parse(JSON.stringify(data));
    sha = newSha;
    adminOpen = true;
    if ($('adminMessage')) $('adminMessage').hidden = true;

    const saved = storageGet(draftKey());
    let note = '';
    if (restore && saved) {
      try {
        const record = JSON.parse(saved);
        const previous = CatalogParser.validate(record.data);
        const base = record.base ? CatalogParser.validate(record.base) : null;
        if (!previous.services.length) throw new Error('empty draft');
        if (base && JSON.stringify(base) === JSON.stringify(baseData)) {
          draft = previous;
        } else if (base && window.MoxDraft) {
          // The store was updated after this draft was saved: keep the edits, never bring back the older prices.
          const edited = window.MoxDraft.changes(base, previous).length > 0;
          const merged = window.MoxDraft.merge(base, previous, baseData);
          draft = CatalogParser.validate(merged.data);
          if (merged.conflicts.length) {
            storageSet(draftKey() + ':before-merge', saved);
            note = `المتجر اتحدّث بعد آخر مرة فتحت فيها اللوحة. سيبنا القيمة المنشورة في: ${merged.conflicts.slice(0, 5).join('، ')}. راجعها لو كنت عدّلتها.`;
          } else if (edited) {
            note = 'المتجر اتحدّث بعد آخر مرة فتحت فيها اللوحة. تعديلاتك اللي ما اتنشرتش لسه موجودة فوق النسخة الجديدة.';
          }
        } else {
          storageSet(draftKey() + ':before-merge', saved);
        }
      } catch (_) {
        draft = JSON.parse(JSON.stringify(data));
      }
    }

    if ($('adminHeading')) $('adminHeading').hidden = false;
    if ($('adminLogin')) $('adminLogin').hidden = true;
    if ($('adminWorkspace')) $('adminWorkspace').hidden = false;
    renderAdmin();
    saveDraft();
    if (note) showAdminMessage(note);
  }

  // --- Admin Bridge Interface for js/admin.js ---
  window.getAdminDraft = () => draft || live;
  window.getAdminPublished = () => baseData || live;
  window.saveAdminDraft = () => {
    saveDraft();
    renderStore();
    renderAdmin();
  };
  window.renderAdminStore = async () => {
    if (!draft) await startWorkspace(live, null);
    if ($('adminHeading')) $('adminHeading').hidden = false;
    if ($('adminLogin')) $('adminLogin').hidden = true;
    if ($('adminWorkspace')) $('adminWorkspace').hidden = false;
    renderAdmin();
    await renderAdminOrders(true);
  };
  /** Live order updates: refresh the orders only, so an edit in progress elsewhere is never re-rendered. */
  window.setAdminOrders = orders => {
    const known = ordersCache && new Set(ordersCache.map(o => o.id));
    ordersCache = orders;
    if (!adminOpen) return;
    renderAdminOrders();
    const fresh = known ? orders.filter(o => !known.has(o.id) && (o.status || 'pending') === 'pending') : [];
    if (fresh.length) toast(fresh.length === 1 ? `طلب جديد: ${fresh[0].id}` : `${fresh.length} طلبات جديدة وصلت.`);
  };
  window.ensureAdminWorkspace = async () => {
    if (draft) {
      if ($('adminHeading')) $('adminHeading').hidden = false;
      if ($('adminLogin')) $('adminLogin').hidden = true;
      if ($('adminWorkspace')) $('adminWorkspace').hidden = false;
      renderAdmin();
      return draft;
    }
    await Promise.race([liveCatalogReady, new Promise(resolve => setTimeout(resolve, 5000))]);
    if (!draft) await startWorkspace(live, null);
    return draft;
  };
  window.showToast = msg => toast(msg);
  window.getStoreCatalog = () => viewData();
  window.repeatMoxOrder = order => {
    const items = (order.items || []).map(it => {
      const service = viewData().services.find(s => s.id === it.serviceId && OrderUtils.isAvailable(s));
      if (!service) return null;
      const plan = service.plans.find(p => (it.planId ? p.id === it.planId : p.label === it.planLabel) && p.available);
      if (!plan && service.plans.length) return null;
      const allowed = new Set((service.fulfillment?.fields || []).filter(f => f.type !== 'password').map(f => f.id));
      return {lineId:OrderUtils.generateOrderCode(),addedAt:Date.now(),serviceId:service.id, planId:plan?.id || null, quantity:Math.min(99,Math.max(1,Number(it.quantity)||1)),
        quoteDetails:plan ? '' : it.planLabel, fields:Object.fromEntries((it.fulfillment || []).filter(f => allowed.has(f.id)).map(f => [f.id,f.value]))};
    }).filter(Boolean);
    if (!items.length) { toast('عروض الطلب غير متاحة الآن. اختار عرض تاني من المتجر.'); return false; }
    saveCartItems([...getCartItems(), ...items]); currentCheckoutStep = 1; openCart();
    toast(items.length < order.items.length ? 'أضفنا العروض المتاحة فقط بالسعر الحالي. راجع السلة وبيانات الحساب.' : 'أضفنا طلبك بالسعر الحالي. راجع السلة وبيانات الحساب قبل التأكيد.');
    return true;
  };

  function draftChanges() {
    return isDirty() ? (window.MoxDraft?.changes(baseData, draft) || ['تعديلات']) : [];
  }
  function updateAdminStatus() {
    const count = draftChanges().length, dirty = isDirty();
    if ($('draftStatus')) {
      $('draftStatus').textContent = !dirty ? 'كل التعديلات منشورة'
        : count === 1 ? 'تعديل واحد لسه ما اتنشرش' : count === 2 ? 'تعديلين لسه ما اتنشروش' : `${count} ${count > 10 ? 'تعديل' : 'تعديلات'} لسه ما اتنشرتش`;
      $('draftStatus').classList.toggle('is-dirty', dirty);
    }
    const mayPublish = canAdmin('publish_github');
    if ($('publishButton')) {
      $('publishButton').disabled = publishing || !dirty || !mayPublish;
      $('publishButton').title = mayPublish ? '' : 'النشر متاح لمالك المتجر فقط';
    }
    if ($('logoutButton')) $('logoutButton').disabled = publishing;
    if ($('lastPublished') && baseData?.updatedAt) $('lastPublished').textContent = `آخر نشر: ${adminDate(baseData.updatedAt)}`;
    updateAdminCounts();
  }
  function updateAdminCounts() {
    if (!draft) return;
    if ($('adminServiceCount')) $('adminServiceCount').textContent = draft.services.length;
    if ($('adminPlanCount')) $('adminPlanCount').textContent = draft.services.reduce((acc, s) => acc + s.plans.length, 0);
    if ($('adminVisibleCount')) $('adminVisibleCount').textContent = draft.services.filter(s => s.visible).length;
    if ($('adminQuoteCount')) $('adminQuoteCount').textContent = draft.services.filter(s => !s.plans.length).length;
  }
  /** On phones each table row becomes a card, so every cell carries its column name. */
  function labelCells(tbody) {
    const heads = [...(tbody.closest('table')?.querySelectorAll('thead th') || [])].map(th => th.textContent.trim());
    tbody.querySelectorAll('tr').forEach(row => [...row.cells].forEach((cell, i) => { if (cell.colSpan === 1) cell.dataset.label = heads[i] || ''; }));
  }

  function renderAdmin() {
    if (!draft) return;

    updateAdminStatus();
    renderAdminTable();
    renderAdminCategories();
    renderAdminPayments();
    renderAdminOrders();
    if (activeServicesView === 'master-plans') {
      renderMasterPlansTable();
    }

    // Populate Settings Form
    if (!settingsDirty && $('settingsForm')) {
      const form = $('settingsForm');
      MoxContent.loadEditor(draft.settings);
      for (const field of ['storeName', 'tagline', 'whatsapp', 'paymentPhone', 'instapay', 'workingHours', 'facebook', 'instagram', 'tiktok', 'telegram', 'announcement']) {
        if (form.elements[field]) {
          form.elements[field].value = draft.settings[field] || '';
        }
      }
      if (form.elements.facebookEnabled) {
        form.elements.facebookEnabled.checked = draft.settings.facebookEnabled !== false;
      }
      if (form.elements.instagramEnabled) {
        form.elements.instagramEnabled.checked = draft.settings.instagramEnabled !== false;
      }
      if (form.elements.tiktokEnabled) {
        form.elements.tiktokEnabled.checked = draft.settings.tiktokEnabled !== false;
      }
      if (form.elements.telegramEnabled) {
        form.elements.telegramEnabled.checked = draft.settings.telegramEnabled !== false;
      }
    }

    // Populate Category Filter dropdown in Services Tab
    const catFilter = $('adminCategoryFilter');
    if (catFilter) {
      const currentVal = catFilter.value;
      catFilter.innerHTML = '<option value="all">كل الأقسام</option>' +
        draft.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      catFilter.value = draft.categories.some(c => c.id === currentVal) ? currentVal : 'all';
    }
  }

  // --- Admin Services Table ---
  function renderAdminTable() {
    if (!draft) return;
    const searchVal = SearchEngine.normalize($('adminSearch')?.value || '');
    const catFilterVal = $('adminCategoryFilter')?.value || 'all';
    const statusFilterVal = $('adminStatusFilter')?.value || 'all';

    const services = draft.services.filter(s => {
      const matchesCategory = catFilterVal === 'all' || s.category === catFilterVal;
      if (!matchesCategory) return false;

      if (statusFilterVal === 'visible' && !s.visible) return false;
      if (statusFilterVal === 'hidden' && s.visible) return false;
      if (statusFilterVal === 'featured' && !s.featured) return false;

      if (!searchVal) return true;
      const searchTarget = SearchEngine.normalize(`${s.name} ${s.mark} ${s.aliases || ''}`);
      return searchTarget.includes(searchVal);
    });

    const tbody = $('adminTableBody');
    if (!tbody) return;

    if (services.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="centered">لا توجد خدمات مطابقة للبحث أو التصفية الحالية.</td></tr>';
      return;
    }

    tbody.innerHTML = services.map(s => {
      const minPrice = SearchEngine.minPrice(s);
      const cat = draft.categories.find(c => c.id === s.category);
      const realIdx = draft.services.findIndex(serv => serv.id === s.id);
      const isFirst = realIdx === 0;
      const isLast = realIdx === draft.services.length - 1;
      const isHidden = !s.visible || s.status === 'hidden';
      const isUnavailable = !isHidden && (s.available === false || s.status === 'unavailable');

      const [state, stateLabel, nextLabel] = isHidden ? ['hidden', 'مخفية', 'إظهارها'] : isUnavailable ? ['off', 'غير متاحة', 'إخفائها'] : ['on', 'ظاهرة ومتاحة', 'جعلها غير متاحة'];
      const image = s.image ? `<img class="admin-thumb" src="${esc(s.image)}" alt="" loading="lazy" decoding="async">` : `<span class="admin-thumb">${icon(cat?.icon || 'layers')}</span>`;

      return `
        <tr>
          <td>
            <div class="admin-service-cell">${image}<div><strong>${serviceNameHtml(s.name)}</strong>${s.badge ? `<small>${esc(s.badge)}</small>` : ''}</div></div>
          </td>
          <td>${esc(cat?.name || s.category)}</td>
          <td>${s.plans.length || '—'}</td>
          <td><b class="admin-money">${minPrice !== null ? `${money(minPrice)} ج.م` : (s.plans.length ? 'غير متاحة' : 'حسب الطلب')}</b></td>
          <td>
            <div class="admin-cell-row">
              <button type="button" class="admin-state is-${state}" data-toggle-status="${esc(s.id)}" title="اضغط لـ${nextLabel}">${stateLabel}</button>
              <button type="button" class="admin-star${s.featured ? ' is-on' : ''}" data-toggle-featured="${esc(s.id)}" aria-pressed="${s.featured}" aria-label="تظهر في مختارات MOX" title="${s.featured ? 'شيلها من مختارات MOX' : 'ضيفها لمختارات MOX'}">${icon('star')}</button>
            </div>
          </td>
          <td>
            <div class="admin-order-controls">
              <input type="number" class="service-pos-input" min="1" max="${draft.services.length}" value="${realIdx + 1}" data-service-pos="${esc(s.id)}" aria-label="ترتيب ${esc(s.name)}" title="اكتب رقم الترتيب واضغط Enter">
              <button type="button" class="admin-icon-btn" data-move-service="${esc(s.id)}" data-dir="up" aria-label="قدّم خطوة" title="قدّم خطوة" ${isFirst ? 'disabled' : ''}>${icon('arrow-up')}</button>
              <button type="button" class="admin-icon-btn" data-move-service="${esc(s.id)}" data-dir="down" aria-label="أخّر خطوة" title="أخّر خطوة" ${isLast ? 'disabled' : ''}>${icon('arrow-down')}</button>
              <button type="button" class="admin-icon-btn" data-move-service="${esc(s.id)}" data-dir="top" aria-label="انقلها لأول المتجر" title="انقلها لأول المتجر" ${isFirst ? 'disabled' : ''}>${icon('arrow-up-to-line')}</button>
            </div>
          </td>
          <td>
            <div class="admin-cell-row">
              <button type="button" class="admin-btn" data-edit-service="${esc(s.id)}">${icon('pencil')}<span>تعديل</span></button>
              <button type="button" class="admin-icon-btn is-danger" data-delete-service="${esc(s.id)}" aria-label="حذف ${esc(s.name)}" title="حذف">${icon('trash-2')}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    labelCells(tbody);
  }

  $('adminSearch')?.addEventListener('input', renderAdminTable);
  $('adminCategoryFilter')?.addEventListener('change', renderAdminTable);
  $('adminStatusFilter')?.addEventListener('change', renderAdminTable);

  // Admin Services Table Actions (Delegation)
  $('adminTableBody')?.addEventListener('click', async event => {
    const editBtn = event.target.closest('[data-edit-service]');
    if (editBtn) {
      openEditor(editBtn.dataset.editService);
      return;
    }

    const delBtn = event.target.closest('[data-delete-service]');
    if (delBtn) {
      const srvId = delBtn.dataset.deleteService;
      const service = draft?.services.find(s => s.id === srvId);
      if (!service) return;
      if (await confirmAction('حذف الخدمة؟', `هل أنت متأكد من حذف خدمة «${service.name}» نهائيًا من الكتالوج؟`, 'حذف الخدمة')) {
        draft.services = draft.services.filter(s => s.id !== srvId);
        saveDraft();
        renderAdmin();
        toast('تم حذف الخدمة بنجاح.');
      }
      return;
    }

    const toggleStatusBtn = event.target.closest('[data-toggle-status]');
    if (toggleStatusBtn) {
      const srvId = toggleStatusBtn.dataset.toggleStatus;
      const service = draft?.services.find(s => s.id === srvId);
      if (!service) return;
      // Cycle: visible -> unavailable -> hidden -> visible
      if (service.visible && service.available !== false && service.status !== 'unavailable') {
        service.visible = true;
        service.available = false;
        service.status = 'unavailable';
        toast(`تم تحويل خدمة «${service.name}» إلى غير متاحة حالياً.`);
      } else if (service.visible) {
        service.visible = false;
        service.available = false;
        service.status = 'hidden';
        toast(`تم إخفاء خدمة «${service.name}» من المتجر.`);
      } else {
        service.visible = true;
        service.available = true;
        service.status = 'visible';
        toast(`تم تفعيل خدمة «${service.name}» وإظهارها للزوار.`);
      }
      saveDraft();
      renderAdminTable();
      return;
    }

    const toggleFeaturedBtn = event.target.closest('[data-toggle-featured]');
    if (toggleFeaturedBtn) {
      const srvId = toggleFeaturedBtn.dataset.toggleFeatured;
      const service = draft?.services.find(s => s.id === srvId);
      if (!service) return;
      service.featured = !service.featured;
      saveDraft();
      renderAdminTable();
      toast(service.featured ? `تمت إضافة «${service.name}» إلى المختارات المميزة.` : `تمت إزالة «${service.name}» من المختارات المميزة.`);
      return;
    }

    const moveBtn = event.target.closest('[data-move-service]');
    if (moveBtn) {
      const srvId = moveBtn.dataset.moveService;
      const dir = moveBtn.dataset.dir;
      const idx = draft?.services.findIndex(s => s.id === srvId);
      if (idx === undefined || idx === -1) return;
      let targetIdx = idx;
      if (dir === 'top') targetIdx = 0;
      else if (dir === 'up') targetIdx = idx - 1;
      else if (dir === 'down') targetIdx = idx + 1;

      if (targetIdx >= 0 && targetIdx < draft.services.length && targetIdx !== idx) {
        const [moved] = draft.services.splice(idx, 1);
        draft.services.splice(targetIdx, 0, moved);
        saveDraft();
        renderAdminTable();
        renderStore();
        toast(`تم تغيير ترتيب «${moved.name}» إلى المركز #${targetIdx + 1}.`);
      }
      return;
    }
  });

  // Direct Position Input Listener for Admin Services
  $('adminTableBody')?.addEventListener('change', event => {
    const input = event.target.closest('[data-service-pos]');
    if (!input || !draft) return;
    const srvId = input.dataset.servicePos;
    const idx = draft.services.findIndex(s => s.id === srvId);
    if (idx === -1) return;
    const newPos = Math.max(1, Math.min(draft.services.length, parseInt(input.value, 10) || 1));
    const targetIdx = newPos - 1;
    if (targetIdx !== idx) {
      const [moved] = draft.services.splice(idx, 1);
      draft.services.splice(targetIdx, 0, moved);
      saveDraft();
      renderAdminTable();
      renderStore();
      toast(`تم نقل «${moved.name}» إلى الترتيب #${newPos}.`);
    }
  });

  // --- Admin Tab Switching ---
  const tabButtons = [...document.querySelectorAll('[data-admin-tab]')];
  function switchTab(button, remember = true) {
    if (settingsDirty && typeof saveSettingsDraft === 'function') {
      saveSettingsDraft(true);
    }
    tabButtons.forEach(b => {
      const active = b === button;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
      const panel = $(b.dataset.adminTab);
      if (panel) panel.hidden = !active;
    });
    const tab = button.dataset.adminTab;
    if ($('adminTitle')) $('adminTitle').textContent = button.querySelector('span').textContent;
    if ($('adminSubtitle')) $('adminSubtitle').textContent = button.dataset.desc || '';
    setAdminMenu(false);
    if (remember) {
      // A refresh, or coming back from the preview, reopens the same section.
      if (location.hash.startsWith('#admin')) history.replaceState(null, '', '#admin/' + tab);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (tab === 'adminOrders') renderAdminOrders();
    if (tab === 'adminReviews') window.MoxReviews?.admin();
    if (tab === 'adminCare') window.MoxCare?.renderAdmin();
    if (tab === 'adminTexts' && typeof window.initTextsAdminPanel === 'function') window.initTextsAdminPanel();
    if (tab === 'adminServiceImages') renderServiceImagesPanel();
  }
  window.openAdminTab = id => {
    const button = tabButtons.find(b => b.dataset.adminTab === id && !b.hidden);
    if (button) switchTab(button);
  };

  /** Phones and tablets: the sections open as a side menu. */
  function setAdminMenu(open) {
    const side = $('adminSide');
    if (!side || side.classList.contains('is-open') === open) return;
    side.classList.toggle('is-open', open);
    $('adminScrim').hidden = !open;
    $('adminMenuBtn').setAttribute('aria-expanded', String(open));
    if (open) side.querySelector('[aria-selected="true"]')?.focus();
    else if (side.contains(document.activeElement)) $('adminMenuBtn').focus();
  }
  $('adminMenuBtn')?.addEventListener('click', () => setAdminMenu(true));
  $('adminMenuClose')?.addEventListener('click', () => setAdminMenu(false));
  $('adminScrim')?.addEventListener('click', () => setAdminMenu(false));
  $('adminSide')?.addEventListener('keydown', event => { if (event.key === 'Escape') setAdminMenu(false); });
  $('adminThemeBtn')?.addEventListener('click', () => $('themeToggle')?.click());

  tabButtons.forEach(b => {
    b.addEventListener('click', () => switchTab(b));
    b.addEventListener('keydown', event => {
      if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const shown = tabButtons.filter(t => !t.hidden);
        let i = shown.indexOf(b);
        i = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : (i + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        shown[i].focus();
      }
    });
  });

  // --- Category Management (Phase 3) ---

  // ============================================================
  // SERVICE IMAGES MANAGER — renderServiceImagesPanel()
  // ============================================================
  let simgActiveTab = {}; // serviceId -> 'desktop' | 'mobile'

  function renderServiceImagesPanel() {
    if (!draft) return;
    const grid = $('serviceImagesGrid');
    if (!grid) return;

    // Populate category filter
    const catFilter = $('simgCategoryFilter');
    if (catFilter) {
      const currentCat = catFilter.value || 'all';
      catFilter.innerHTML = '<option value="all">كل الأقسام</option>' +
        draft.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      catFilter.value = draft.categories.some(c => c.id === currentCat) ? currentCat : 'all';
    }

    _refreshSimgGrid();

    // Bind search & filter
    const search = $('simgSearch');
    if (search && !search._simgBound) {
      search._simgBound = true;
      search.addEventListener('input', _refreshSimgGrid);
    }
    if (catFilter && !catFilter._simgBound) {
      catFilter._simgBound = true;
      catFilter.addEventListener('change', _refreshSimgGrid);
    }
  }

  function _refreshSimgGrid() {
    const grid = $('serviceImagesGrid');
    if (!grid || !draft) return;

    const searchVal = ($('simgSearch')?.value || '').toLowerCase().trim();
    const catVal = $('simgCategoryFilter')?.value || 'all';

    const services = draft.services.filter(s => {
      if (catVal !== 'all' && s.category !== catVal) return false;
      if (searchVal) {
        const haystack = `${s.name} ${s.mark || ''} ${s.aliases || ''}`.toLowerCase();
        if (!haystack.includes(searchVal)) return false;
      }
      return true;
    });

    if (services.length === 0) {
      grid.innerHTML = `<div class="simg-empty"><p>لا توجد خدمات مطابقة للبحث أو التصفية.</p></div>`;
      return;
    }

    grid.innerHTML = services.map(s => _buildSimgCard(s)).join('');
    hydrateIcons(grid);

    // Bind events for each card
    services.forEach(s => _bindSimgCardEvents(s.id));
  }

  function _buildSimgCard(s) {
    const activeDevice = simgActiveTab[s.id] || 'desktop';
    const cat = draft.categories.find(c => c.id === s.category);
    const hasDesktop = Boolean(s.image);
    const hasMobile = Boolean(s.mobileImage);

    let statusClass = 'has-none';
    let statusText = 'لا توجد صور مخصصة';
    if (hasDesktop && hasMobile) { statusClass = 'has-both'; statusText = 'صورة كمبيوتر وموبايل'; }
    else if (hasDesktop) { statusClass = 'has-desktop'; statusText = 'صورة كمبيوتر فقط'; }
    else if (hasMobile) { statusClass = 'has-mobile'; statusText = 'صورة موبايل فقط'; }

    const isDesktopActive = activeDevice === 'desktop';
    const currentImg = isDesktopActive ? s.image : (s.mobileImage || s.image);
    const hasCurrentImg = isDesktopActive ? hasDesktop : (hasMobile || hasDesktop);
    const ratioClass = isDesktopActive ? 'desktop-ratio' : 'mobile-ratio';
    const specLabel = isDesktopActive
      ? '1200 × 600 بكسل — نسبة 2:1'
      : '800 × 800 بكسل — نسبة 1:1';
    const uploadLabel = isDesktopActive
      ? (hasDesktop ? 'تغيير الصورة' : 'رفع صورة')
      : (hasMobile ? 'تغيير الصورة' : 'رفع صورة');

    const previewContent = hasCurrentImg
      ? `<img class="simg-preview-img" src="${esc(currentImg)}" alt="${esc(s.name)}" loading="lazy">`
      : `<div class="simg-preview-placeholder"><i data-icon="image"></i><span>لا توجد صورة بعد</span></div>`;

    return `
      <div class="simg-card" data-simg-service="${esc(s.id)}">

        <!-- Service name -->
        <div class="simg-card-name-row">
          <span class="simg-card-name" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="simg-card-cat">${esc(cat?.name || s.category)}</span>
        </div>

        <!-- Device tabs -->
        <div class="simg-card-tabs">
          <button type="button" class="simg-card-tab-btn ${isDesktopActive ? 'active' : ''}" data-simg-tab="desktop" data-simg-id="${esc(s.id)}">
            <i data-icon="monitor"></i> كمبيوتر
          </button>
          <button type="button" class="simg-card-tab-btn ${!isDesktopActive ? 'active' : ''}" data-simg-tab="mobile" data-simg-id="${esc(s.id)}">
            <i data-icon="smartphone"></i> موبايل
          </button>
        </div>

        <!-- Image preview -->
        <div class="simg-preview-area ${ratioClass}">
          ${previewContent}
          <div class="simg-preview-overlay">
            <label class="button button-outline small" style="cursor:pointer;background:rgba(0,0,0,0.7);border-color:rgba(255,255,255,0.3);color:#fff;" title="${specLabel}">
              <i data-icon="upload"></i>
              <span>رفع صورة</span>
              <input type="file" accept="image/*" class="simg-file-input" data-simg-upload="${esc(s.id)}" data-simg-device="${isDesktopActive ? 'desktop' : 'mobile'}">
            </label>
          </div>
        </div>

        <!-- Upload zone -->
        <div class="simg-upload-zone">
          <div class="simg-upload-label">
            <i data-icon="info"></i>
            ${specLabel}
          </div>
          <div class="simg-upload-actions">
            ${window.MoxServiceArt?.desktop(s.id) ? `<button type="button" class="button button-outline small" data-simg-default="${esc(s.id)}" data-simg-device="${activeDevice}">الصورة الأصلية</button>` : ''}
            <label class="simg-upload-btn ${hasCurrentImg ? 'has-image' : ''}" title="${specLabel}">
              <i data-icon="${hasCurrentImg ? 'refresh-cw' : 'upload'}"></i>
              <span>${uploadLabel}</span>
              <input type="file" accept="image/*" class="simg-file-input" data-simg-upload="${esc(s.id)}" data-simg-device="${isDesktopActive ? 'desktop' : 'mobile'}">
            </label>
            ${hasCurrentImg ? `
            <button type="button" class="simg-remove-btn" data-simg-remove="${esc(s.id)}" data-simg-device="${isDesktopActive ? 'desktop' : 'mobile'}" title="حذف هذه الصورة" aria-label="حذف الصورة">
              <i data-icon="trash-2"></i>
            </button>` : ''}
          </div>
        </div>

        <!-- Status row -->
        <div class="simg-status-row">
          <div class="simg-status-dot ${statusClass}"></div>
          <span>${statusText}</span>
          <button type="button" class="button button-outline small" data-simg-open-editor="${esc(s.id)}" title="فتح محرر الخدمة الكامل">
            <i data-icon="pencil"></i> تعديل الخدمة
          </button>
        </div>

      </div>
    `;
  }

  function _bindSimgCardEvents(serviceId) {
    const card = document.querySelector(`[data-simg-service="${serviceId}"]`);
    if (!card) return;
    card.querySelector('[data-simg-default]')?.addEventListener('click', event => {
      const service = draft.services.find(s => s.id === serviceId);
      if (!service) return;
      if (event.currentTarget.dataset.simgDevice === 'mobile') service.mobileImage = window.MoxServiceArt.mobile(serviceId);
      else service.image = window.MoxServiceArt.desktop(serviceId);
      service.mobileShowWordmark = false;
      saveDraft(); _refreshSimgGrid();
      toast('تمت استعادة الصورة الأصلية في المسودة. انشر التعديلات لإظهارها للعملاء.');
    });

    // Tab switching (desktop / mobile)
    card.querySelectorAll('[data-simg-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        simgActiveTab[serviceId] = btn.dataset.simgTab;
        _refreshSimgGrid();
      });
    });

    // File upload inputs
    card.querySelectorAll('[data-simg-upload]').forEach(input => {
      input.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const device = input.dataset.simgDevice;
        const srvId = input.dataset.simgUpload;
        const service = draft?.services.find(s => s.id === srvId);
        if (!service) return;

        try {
          // Show loading on card
          const uploadBtn = input.closest('.simg-upload-btn, label');
          if (uploadBtn) { uploadBtn.style.opacity = '0.5'; uploadBtn.style.pointerEvents = 'none'; }

          let dataUrl;
          if (device === 'desktop') {
            // Compress to 2:1 (1200x600) for desktop
            if (ImageUtils && typeof ImageUtils.compressImage === 'function') {
              dataUrl = await ImageUtils.compressImage(file, { maxWidth: 1200, maxHeight: 600, quality: 0.88 });
            } else {
              dataUrl = await _readFileAsDataUrl(file);
            }
            service.image = dataUrl;
            simgActiveTab[srvId] = 'desktop';
          } else {
            // Compress to 1:1 (800x800) for mobile
            if (ImageUtils && typeof ImageUtils.compressImage === 'function') {
              dataUrl = await ImageUtils.compressImage(file, { maxWidth: 800, maxHeight: 800, quality: 0.88 });
            } else {
              dataUrl = await _readFileAsDataUrl(file);
            }
            service.mobileImage = dataUrl;
            simgActiveTab[srvId] = 'mobile';
          }

          saveDraft();
          _refreshSimgGrid();
          toast(`✅ تم رفع صورة ${device === 'desktop' ? 'الكمبيوتر' : 'الموبايل'} لخدمة «${service.name}» بنجاح.`);
        } catch (err) {
          console.error('Image upload error:', err);
          toast('تعذّر رفع الصورة. تأكد من صحة الملف وحاول مجدداً.');
        } finally {
          // Reset input value so same file can be re-selected
          e.target.value = '';
        }
      });
    });

    // Remove image buttons
    card.querySelectorAll('[data-simg-remove]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const srvId = btn.dataset.simgRemove;
        const device = btn.dataset.simgDevice;
        const service = draft?.services.find(s => s.id === srvId);
        if (!service) return;

        const fieldLabel = device === 'desktop' ? 'صورة الكمبيوتر' : 'صورة الموبايل';
        if (!await confirmAction('حذف الصورة؟', `هل تريد حذف ${fieldLabel} لخدمة «${service.name}»؟`, 'نعم، احذف')) return;

        if (device === 'desktop') {
          service.image = '';
        } else {
          service.mobileImage = '';
        }
        saveDraft();
        _refreshSimgGrid();
        toast(`تم حذف ${fieldLabel} لخدمة «${service.name}».`);
      });
    });

    // Open full editor
    card.querySelectorAll('[data-simg-open-editor]').forEach(btn => {
      btn.addEventListener('click', () => {
        openEditor(btn.dataset.simgOpenEditor);
      });
    });
  }

  // Helper: read file as base64 data URL (fallback if ImageUtils not available)
  function _readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // --- Category Management (Phase 3) ---
  function renderAdminCategories() {
    if (!draft) return;
    const tbody = $('adminCategoriesBody');
    if (!tbody) return;

    tbody.innerHTML = draft.categories.map(cat => {
      const count = draft.services.filter(s => s.category === cat.id).length;
      return `
        <tr>
          <td>${icon(cat.icon)}</td>
          <td><strong>${esc(cat.name)}</strong></td>
          <td><code>${esc(cat.id)}</code></td>
          <td>${count}</td>
          <td>
            <div class="admin-cell-row">
              <button type="button" class="admin-btn" data-edit-cat="${esc(cat.id)}">${icon('pencil')}<span>تعديل</span></button>
              <button type="button" class="admin-icon-btn is-danger" data-delete-cat="${esc(cat.id)}" aria-label="حذف ${esc(cat.name)}" title="حذف">${icon('trash-2')}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    labelCells(tbody);
  }

  function openCategoryDialog(catId = null) {
    editingCategoryId = catId;
    const existing = draft.categories.find(c => c.id === catId);
    $('categoryDialogTitle').textContent = existing ? 'تعديل قسم' : 'إضافة قسم جديد';

    const idInput = $('catIdInput');
    const nameInput = $('catNameInput');
    const iconSelect = $('catIconSelect');

    idInput.value = existing ? existing.id : '';
    idInput.disabled = Boolean(existing); // Do not rename ID of existing categories to preserve foreign keys
    nameInput.value = existing ? existing.name : '';

    const iconLabels = Config.ICON_LABELS || {};
    iconSelect.innerHTML = Object.entries(iconLabels).map(([val, label]) => `
      <option value="${val}" ${existing?.icon === val ? 'selected' : ''}>${label} (${val})</option>
    `).join('');

    if ($('categoryError')) $('categoryError').hidden = true;
    categoryDirty = false;
    $('categoryDialog').showModal();
  }

  async function requestCategoryClose() {
    if (categoryDirty && !await confirmAction('تغييرات غير محفوظة', 'هل ترغب في إغلاق نافذة القسم وتجاهل التعديلات؟', 'إغلاق وتجاهل')) {
      return;
    }
    categoryDirty = false;
    closeDialog('categoryDialog');
  }

  $('categoryForm')?.addEventListener('input', () => { categoryDirty = true; });
  $('categoryDialog')?.addEventListener('cancel', event => {
    event.preventDefault();
    requestCategoryClose();
  });

  $('addCategoryButton')?.addEventListener('click', () => openCategoryDialog(null));

  $('adminCategoriesBody')?.addEventListener('click', async event => {
    const editBtn = event.target.closest('[data-edit-cat]');
    if (editBtn) {
      openCategoryDialog(editBtn.dataset.editCat);
      return;
    }

    const delBtn = event.target.closest('[data-delete-cat]');
    if (delBtn) {
      const catId = delBtn.dataset.deleteCat;
      const linkedCount = draft.services.filter(s => s.category === catId).length;
      if (linkedCount > 0) {
        toast(`لا يمكن حذف هذا القسم لأنه يحتوي على ${linkedCount} خدمة حاليًا. انقل الخدمات لقسم آخر أولًا.`);
        return;
      }
      if (draft.categories.length <= 1) {
        toast('يجب أن يتبقى قسم واحد على الأقل في المتجر.');
        return;
      }
      if (await confirmAction('حذف القسم؟', 'هل أنت متأكد من حذف هذا القسم من الكتالوج؟', 'حذف القسم')) {
        draft.categories = draft.categories.filter(c => c.id !== catId);
        saveDraft();
        renderAdmin();
        toast('تم حذف القسم بنجاح.');
      }
    }
  });

  $('categoryForm')?.addEventListener('submit', event => {
    event.preventDefault();
    if (!adminOpen || !draft || publishing) return;

    try {
      const id = $('catIdInput').value.trim().toLowerCase();
      const name = $('catNameInput').value.trim();
      const iconVal = $('catIconSelect').value;

      if (!id || !name) throw new Error('يرجى ملء جميع الحقول المطلوبة.');
      if (!/^[a-z0-9-]+$/.test(id)) throw new Error('معرّف القسم يجب أن يتكون من أحرف إنجليزية وأرقام وشرطات فقط.');

      const next = JSON.parse(JSON.stringify(draft));
      if (editingCategoryId) {
        const cat = next.categories.find(c => c.id === editingCategoryId);
        if (cat) {
          cat.name = name;
          cat.icon = iconVal;
        }
      } else {
        if (next.categories.some(c => c.id === id)) {
          throw new Error('معرّف القسم مكرر، يرجى اختيار معرّف آخر.');
        }
        next.categories.push({ id, name, icon: iconVal });
      }

      draft = CatalogParser.validate(next);
      categoryDirty = false;
      saveDraft();
      renderAdmin();
      closeDialog('categoryDialog');
      toast('تم حفظ القسم في المسودة.');
    } catch (err) {
      if ($('categoryError')) {
        $('categoryError').textContent = err.message;
        $('categoryError').hidden = false;
      }
    }
  });

  // --- Payment Methods Management ---
  function renderAdminPayments() {
    if (!draft) return;
    const tbody = $('adminPaymentsBody');
    if (!tbody) return;

    if (!Array.isArray(draft.paymentMethods) || draft.paymentMethods.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="centered">لا توجد وسائل دفع مضافة حاليًا. انقر على «إضافة وسيلة دفع» للبدء.</td></tr>';
      return;
    }

    tbody.innerHTML = draft.paymentMethods.map((pm, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === draft.paymentMethods.length - 1;
      const statusHtml = `<button type="button" class="admin-state is-${pm.enabled ? 'on' : 'hidden'}" data-toggle-pm-status="${esc(pm.id)}" title="اضغط ${pm.enabled ? 'للإيقاف' : 'للتشغيل'}">${pm.enabled ? 'شغالة' : 'متوقفة'}</button>`;

      const linkHtml = pm.link
        ? `<a href="${esc(pm.link)}" target="_blank" rel="noopener noreferrer" class="admin-link">${icon('external-link')} جرّب الرابط</a>`
        : '<span class="field-hint">—</span>';

      return `
        <tr>
          <td><span class="payment-icon-badge">${icon(pm.icon || 'wallet-cards')}</span></td>
          <td>
            <strong>${esc(pm.name)}</strong>
          </td>
          <td><strong dir="ltr">${esc(pm.number)}</strong>${pm.accountName ? `<small class="admin-pay-method">باسم <bdi>${esc(pm.accountName)}</bdi></small>` : ''}</td>
          <td>${linkHtml}</td>
          <td>${statusHtml}</td>
          <td>
            <div class="admin-order-controls">
              <button type="button" class="admin-icon-btn" data-move-pm-up="${esc(pm.id)}" ${isFirst ? 'disabled' : ''} aria-label="قدّم" title="قدّم">${icon('arrow-up')}</button>
              <button type="button" class="admin-icon-btn" data-move-pm-down="${esc(pm.id)}" ${isLast ? 'disabled' : ''} aria-label="أخّر" title="أخّر">${icon('arrow-down')}</button>
            </div>
          </td>
          <td>
            <div class="admin-cell-row">
              <button type="button" class="admin-btn" data-edit-pm="${esc(pm.id)}">${icon('pencil')}<span>تعديل</span></button>
              <button type="button" class="admin-icon-btn is-danger" data-delete-pm="${esc(pm.id)}" aria-label="حذف ${esc(pm.name)}" title="حذف">${icon('trash-2')}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    labelCells(tbody);
  }

  function openPaymentDialog(pmId = null) {
    editingPaymentMethodId = pmId;
    const existing = (draft?.paymentMethods || []).find(m => m.id === pmId);
    $('paymentDialogTitle').textContent = existing ? 'تعديل وسيلة الدفع' : 'إضافة وسيلة دفع جديدة';

    // Populate Presets dropdown
    const presetSelect = $('paymentTemplateSelect');
    if (presetSelect) {
      const templates = Config.PAYMENT_TEMPLATES || [];
      presetSelect.innerHTML = '<option value="">اختار وسيلة جاهزة</option>' +
        templates.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
      presetSelect.value = '';
    }

    $('pmIdInput').value = existing ? existing.id : '';
    $('pmIdInput').disabled = Boolean(existing);
    $('pmNameInput').value = existing ? existing.name : '';
    $('pmNumberInput').value = existing ? existing.number : '';
    $('pmAccountNameInput').value = existing ? (existing.accountName || '') : '';
    $('pmLinkInput').value = existing ? (existing.link || '') : '';
    $('pmDescriptionInput').value = existing ? (existing.description || '') : '';
    $('pmEnabledInput').checked = existing ? existing.enabled : true;

    // Icons dropdown
    const iconSelect = $('pmIconSelect');
    const paymentIcons = ['wallet-cards', 'credit-card', 'smartphone', 'coins', 'shopping-bag', 'globe', 'zap', 'shield-check'];
    const iconLabels = Config.ICON_LABELS || {};
    iconSelect.innerHTML = paymentIcons.map(val => `
      <option value="${val}" ${(existing?.icon || 'wallet-cards') === val ? 'selected' : ''}>
        ${iconLabels[val] || val} (${val})
      </option>
    `).join('');

    if ($('paymentError')) $('paymentError').hidden = true;
    paymentDirty = false;
    $('paymentDialog').showModal();
  }

  async function requestPaymentClose() {
    if (paymentDirty && !await confirmAction('تغييرات غير محفوظة', 'هل ترغب في إغلاق نافذة وسيلة الدفع وتجاهل التعديلات؟', 'إغلاق وتجاهل')) {
      return;
    }
    paymentDirty = false;
    closeDialog('paymentDialog');
  }

  $('paymentForm')?.addEventListener('input', () => { paymentDirty = true; });
  $('paymentDialog')?.addEventListener('cancel', event => {
    event.preventDefault();
    requestPaymentClose();
  });

  $('paymentTemplateSelect')?.addEventListener('change', event => {
    const val = event.target.value;
    if (!val) return;
    const t = (Config.PAYMENT_TEMPLATES || []).find(tmpl => tmpl.id === val);
    if (!t) return;

    if (!editingPaymentMethodId) {
      $('pmIdInput').value = t.id;
    }
    $('pmNameInput').value = t.name;
    $('pmNumberInput').value = t.number;
    $('pmAccountNameInput').value = t.accountName || '';
    $('pmLinkInput').value = t.link || '';
    $('pmDescriptionInput').value = t.description || '';
    $('pmIconSelect').value = t.icon || 'wallet-cards';
    $('pmEnabledInput').checked = t.enabled !== false;
  });

  $('addPaymentButton')?.addEventListener('click', () => openPaymentDialog(null));

  $('adminPaymentsBody')?.addEventListener('click', async event => {
    const toggleBtn = event.target.closest('[data-toggle-pm-status]');
    if (toggleBtn) {
      const pmId = toggleBtn.dataset.togglePmStatus;
      const pm = (draft?.paymentMethods || []).find(m => m.id === pmId);
      if (pm) {
        pm.enabled = !pm.enabled;
        draft = CatalogParser.validate(draft);
        saveDraft();
        renderAdmin();
        toast(pm.enabled ? `تم تفعيل ${pm.name}.` : `تم تعطيل ${pm.name}.`);
      }
      return;
    }

    const moveUpBtn = event.target.closest('[data-move-pm-up]');
    if (moveUpBtn) {
      const pmId = moveUpBtn.dataset.movePmUp;
      const idx = (draft?.paymentMethods || []).findIndex(m => m.id === pmId);
      if (idx > 0) {
        const temp = draft.paymentMethods[idx];
        draft.paymentMethods[idx] = draft.paymentMethods[idx - 1];
        draft.paymentMethods[idx - 1] = temp;
        draft = CatalogParser.validate(draft);
        saveDraft();
        renderAdmin();
        toast('تم تقديم ترتيب وسيلة الدفع.');
      }
      return;
    }

    const moveDownBtn = event.target.closest('[data-move-pm-down]');
    if (moveDownBtn) {
      const pmId = moveDownBtn.dataset.movePmDown;
      const idx = (draft?.paymentMethods || []).findIndex(m => m.id === pmId);
      if (idx >= 0 && idx < (draft?.paymentMethods || []).length - 1) {
        const temp = draft.paymentMethods[idx];
        draft.paymentMethods[idx] = draft.paymentMethods[idx + 1];
        draft.paymentMethods[idx + 1] = temp;
        draft = CatalogParser.validate(draft);
        saveDraft();
        renderAdmin();
        toast('تم تأخير ترتيب وسيلة الدفع.');
      }
      return;
    }

    const editBtn = event.target.closest('[data-edit-pm]');
    if (editBtn) {
      openPaymentDialog(editBtn.dataset.editPm);
      return;
    }

    const delBtn = event.target.closest('[data-delete-pm]');
    if (delBtn) {
      const pmId = delBtn.dataset.deletePm;
      if (draft.paymentMethods.length <= 1) {
        toast('يجب أن تتبقى وسيلة دفع واحدة على الأقل.');
        return;
      }
      const pm = draft.paymentMethods.find(m => m.id === pmId);
      if (await confirmAction('حذف وسيلة الدفع؟', `هل أنت متأكد من حذف "${pm?.name || pmId}" نهائيًا؟`, 'حذف وسيلة الدفع')) {
        draft.paymentMethods = draft.paymentMethods.filter(m => m.id !== pmId);
        draft = CatalogParser.validate(draft);
        saveDraft();
        renderAdmin();
        toast('تم حذف وسيلة الدفع بنجاح.');
      }
    }
  });

  $('paymentForm')?.addEventListener('submit', event => {
    event.preventDefault();
    if (!adminOpen || !draft || publishing) return;

    try {
      const id = $('pmIdInput').value.trim().toLowerCase();
      const name = $('pmNameInput').value.trim();
      const number = $('pmNumberInput').value.trim();
      const accountName = $('pmAccountNameInput').value.trim();
      const link = $('pmLinkInput').value.trim();
      const iconVal = $('pmIconSelect').value;
      const description = $('pmDescriptionInput').value.trim();
      const enabled = $('pmEnabledInput').checked;

      if (!id || !name || !number) {
        throw new Error('يرجى ملء الحقول الإلزامية (اسم الوسيلة، المعرّف، ورقم/حساب الدفع).');
      }
      if (!/^[a-z0-9-]+$/.test(id)) {
        throw new Error('معرّف وسيلة الدفع يجب أن يتكون من أحرف إنجليزية وأرقام وشرطات فقط.');
      }

      const next = JSON.parse(JSON.stringify(draft));
      if (!Array.isArray(next.paymentMethods)) {
        next.paymentMethods = [];
      }

      if (editingPaymentMethodId) {
        const pm = next.paymentMethods.find(m => m.id === editingPaymentMethodId);
        if (pm) {
          pm.name = name;
          pm.number = number;
          pm.accountName = accountName;
          pm.link = link;
          pm.description = description;
          pm.icon = iconVal;
          pm.enabled = enabled;
          if (pm.id === 'vodafone-cash' || pm.id.includes('vodafone')) next.settings.paymentPhone = number;
          if (pm.id === 'instapay' || pm.id.includes('insta')) next.settings.instapay = number;
        }
      } else {
        if (next.paymentMethods.some(m => m.id === id)) {
          throw new Error('معرّف وسيلة الدفع مكرر، يرجى اختيار معرّف آخر.');
        }
        next.paymentMethods.push({
          id,
          name,
          number,
          accountName,
          link,
          description,
          icon: iconVal,
          enabled
        });
      }

      draft = CatalogParser.validate(next);
      paymentDirty = false;
      saveDraft();
      renderAdmin();
      closeDialog('paymentDialog');
      toast('تم حفظ وسيلة الدفع في المسودة بنجاح.');
    } catch (err) {
      if ($('paymentError')) {
        $('paymentError').textContent = err.message;
        $('paymentError').hidden = false;
      }
    }
  });

  // Admin image previews: say so when a picture cannot load. Image errors do not bubble, so capture them.
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-preview-image')) return;
    const note = document.createElement('p');
    note.className = 'preview-image-error'; note.setAttribute('role', 'status');
    note.textContent = 'الصورة مش بتفتح. راجع الرابط أو ارفعها تاني.';
    img.replaceWith(note);
  }, true);

  // --- Admin Orders & Receipts Management ---
  let activeViewerReceipt = null;

  /** The price in an order comes from the customer's browser, so compare it with the catalog. */
  function priceWarning(order) {
    const check = OrderUtils.priceCheck(order, live);
    if (check) return `<span class="order-price-alert" role="note">أقل من سعر الموقع الحالي (${esc(money(check.expected))} ج.م). راجع قبل التنفيذ.</span>`;
    return order.malformed ? '<span class="order-price-alert" role="note">الطلب فيه بيانات غير سليمة. راجعه مع العميل.</span>' : '';
  }

  /** Draws the orders already in memory; `refresh` reads them again from the cloud. */
  async function renderAdminOrders(refresh = false) {
    const tbody = $('adminOrdersTableBody');
    const emptyState = $('adminOrdersEmptyState');
    if (!tbody) return;
    const showEmpty = (title, text) => {
      tbody.innerHTML = '';
      tbody.closest('.table-container').hidden = true;
      $('adminOrdersEmptyTitle').textContent = title;
      $('adminOrdersEmptyText').textContent = text;
      emptyState.hidden = false;
    };

    try {
      if (refresh || !ordersCache) {
        ordersCache = typeof window.MoxFirebase?.getOrders === 'function' ? await window.MoxFirebase.getOrders() : await MoxOrderStore.getOrders();
      }
    } catch (err) {
      console.error('Failed to load orders:', err);
      if (!ordersCache) {
        showEmpty('الطلبات ما اتحمّلتش', 'راجع الإنترنت وحدّث الصفحة. الطلبات نفسها محفوظة على السحابة.');
        showAdminMessage('تعذر تحميل الطلبات من السحابة. راجع الاتصال، ولو المشكلة فضلت سجّل خروج وادخل تاني.');
        return;
      }
    }
    const orders = ordersCache;
    updateOrdersBadgeCount();

    if (typeof window.MoxFirebase?.computeKPIs === 'function') {
      const kpi = window.MoxFirebase.computeKPIs(orders);
      if ($('kpiTotalOrders')) $('kpiTotalOrders').textContent = kpi.totalOrders;
      if ($('kpiPendingOrders')) $('kpiPendingOrders').textContent = kpi.pendingOrders;
      if ($('kpiDeliveredOrders')) $('kpiDeliveredOrders').textContent = kpi.deliveredOrders;
      if ($('kpiRevenue')) $('kpiRevenue').textContent = money(kpi.totalRevenue || 0) + ' ج.م';
      if ($('kpiPopularService')) $('kpiPopularService').textContent = (kpi.popularService || '—').split(' — ')[0];
    }

    const searchVal = ($('ordersSearch')?.value || '').trim().toLowerCase();
    const statusFilterVal = $('ordersStatusFilter')?.value || 'all';
    const filtered = orders.filter(o => {
      if (statusFilterVal !== 'all' && (o.status || 'pending') !== statusFilterVal) return false;
      if (!searchVal) return true;
      return [
        o.id, o.customerName, o.customerAccount, o.customerPhone, o.transferNumber, o.paymentMethod, o.notes, o.serviceName, o.planLabel,
        ...(o.items || []).flatMap(it => [it.serviceName, it.planLabel, ...(Array.isArray(it.fulfillment) ? it.fulfillment.map(f => f.value) : [])])
      ].filter(Boolean).join(' ').toLowerCase().includes(searchVal);
    });

    if (!filtered.length) {
      if (orders.length) showEmpty('مفيش طلبات بالبحث ده', 'غيّر كلمة البحث أو اختار «كل الحالات».');
      else showEmpty('مفيش طلبات لسه', 'أول ما عميل يبعت طلب هيظهر هنا على طول ببياناته وإيصاله.');
      return;
    }
    emptyState.hidden = true;
    tbody.closest('.table-container').hidden = false;

    const statuses = Object.values(Config.ORDER_STATUSES || {});
    const line = (label, value, dir = 'auto') => value ? `<div><small>${label}</small> <bdi dir="${dir}">${esc(value)}</bdi></div>` : '';
    tbody.innerHTML = filtered.map(o => {
      const items = Array.isArray(o.items) && o.items.length ? o.items : [{ serviceName: o.serviceName || 'طلب مخصص', planLabel: o.planLabel }];
      const itemsHtml = items.map(it => {
        const fields = (Array.isArray(it.fulfillment) ? it.fulfillment : []).map(f => line(esc(f.label) + ':', f.value)).join('');
        return `<div class="admin-order-item"><strong>${esc(it.serviceName)}</strong><span><span class="admin-plan-label" dir="auto">${esc(it.planLabel || "")}</span>${it.quantity > 1 ? ` <b class="admin-qty">× ${esc(it.quantity)}</b>` : ''}</span>${fields}</div>`;
      }).join('');
      const customer = (o.customerName ? `<strong>${esc(o.customerName)}</strong>` : '')
        + line('الموبايل:', o.customerPhone, 'ltr') + line('الحساب:', o.customerAccount) + line('محوّل من:', o.transferNumber, 'ltr') + line('ملاحظة:', o.notes);
      const status = o.status || 'pending';
      const receiptUrl = o.hasReceipt ? OrderUtils.safeReceiptUrl(o.receipt?.dataUrl) : '';
      const phone = o.customerPhone ? OrderUtils.cleanWhatsAppNumber(o.customerPhone) : '';
      const id = esc(o.id);
      return `
        <tr data-order-row="${id}" data-status="${esc(status)}">
          <td><strong class="admin-order-id" dir="ltr">${id}</strong><small>${esc(orderDate(o))}</small></td>
          <td><div class="admin-order-customer">${customer || '—'}</div></td>
          <td>${itemsHtml}</td>
          <td><strong class="admin-money">${esc(money(o.total || 0))} ج.م</strong><small class="admin-pay-method">${esc(o.paymentMethod || '')}</small>${priceWarning(o)}</td>
          <td>${receiptUrl
            ? `<button type="button" class="admin-receipt" data-order-action="view-receipt" data-order-id="${id}" aria-label="كبّر إيصال ${id}" title="كبّر الإيصال"><img src="${esc(receiptUrl)}" alt="" loading="lazy"></button>`
            : '<span class="admin-muted">مفيش</span>'}</td>
          <td>
            <select class="admin-status-select" data-status="${esc(status)}" data-order-action="change-status" data-order-id="${id}" aria-label="حالة الطلب ${id}">
              ${statuses.map(st => `<option value="${st.id}"${st.id === status ? ' selected' : ''}>${esc(st.label)}</option>`).join('')}
            </select>
            <div class="admin-cell-row">
              <button type="button" class="admin-btn" data-order-action="view-details" data-order-id="${id}">${icon('eye')}<span>التفاصيل</span></button>
              ${OrderUtils.isValidWhatsAppNumber(phone) ? `<a class="admin-icon-btn" href="https://wa.me/${phone}?text=${encodeURIComponent(`أهلًا بيك من MOX STORE\nبخصوص طلبك رقم ${o.id}:`)}" target="_blank" rel="noopener noreferrer" aria-label="كلّم العميل على واتساب" title="كلّم العميل على واتساب">${icon('message-circle')}</a>` : ''}
              <button type="button" class="admin-icon-btn is-danger" data-order-action="delete-order" data-order-id="${id}" aria-label="حذف الطلب ${id}" title="حذف">${icon('trash-2')}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    labelCells(tbody);
  }

  /** The listener confirms the change later; until then show it in the list straight away. */
  function patchCachedOrder(id, status) {
    if (ordersCache) ordersCache = status ? ordersCache.map(o => o.id === id ? { ...o, status } : o) : ordersCache.filter(o => o.id !== id);
    return renderAdminOrders();
  }

  // Admin Orders Table Interactions (Click & Change)
  $('adminOrders')?.addEventListener('change', async event => {
    const statusSelect = event.target.closest('[data-order-action="change-status"]');
    if (statusSelect) {
      const orderId = statusSelect.dataset.orderId;
      const newStatus = statusSelect.value;
      try {
        if (window.MoxFirebase && typeof window.MoxFirebase.updateOrderStatus === 'function') {
          await window.MoxFirebase.updateOrderStatus(orderId, newStatus);
        } else {
          await MoxOrderStore.updateOrderStatus(orderId, newStatus);
        }
        toast(`تم تحديث حالة الطلب ${orderId} إلى: ${statusSelect.options[statusSelect.selectedIndex]?.text}`);
        await patchCachedOrder(orderId, newStatus);
      } catch (e) {
        toast(`فشل تحديث الحالة: ${e.message}`);
        await renderAdminOrders(); // Put the real status back in the list.
      }
    }
  });

  $('adminOrders')?.addEventListener('click', async event => {
    // View Details Modal
    const detailsBtn = event.target.closest('[data-order-action="view-details"]');
    if (detailsBtn) {
      const orderId = detailsBtn.dataset.orderId;
      let order = null;
      if (window.MoxFirebase && typeof window.MoxFirebase.getOrder === 'function') {
        order = await window.MoxFirebase.getOrder(orderId);
      }
      if (!order) order = await MoxOrderStore.getOrder(orderId);
      if (!order) {
        toast('لم يتم العثور على بيانات الطلب.');
        return;
      }

      if ($('orderModalCode')) $('orderModalCode').textContent = '#' + order.id;
      window.MoxCare?.renderOrderAdmin(order);
      if ($('orderModalCustomerName')) $('orderModalCustomerName').textContent = order.customerName || 'عميل MOX';
      if ($('orderModalCustomerPhone')) $('orderModalCustomerPhone').textContent = order.customerPhone || '—';
      
      const emailRow = $('orderModalEmailRow');
      if (emailRow) {
        emailRow.hidden = !order.customerEmail;
        if (order.customerEmail) $('orderModalCustomerEmail').textContent = order.customerEmail;
      }

      const accRow = $('orderModalAccountRow');
      if (accRow) {
        accRow.hidden = !order.customerAccount;
        if (order.customerAccount) $('orderModalCustomerAccount').textContent = order.customerAccount;
      }

      const notesRow = $('orderModalNotesRow');
      if (notesRow) {
        notesRow.hidden = !order.notes;
        if (order.notes) $('orderModalCustomerNotes').textContent = order.notes;
      }

      const dateStr = orderDate(order);
      if ($('orderModalDate')) $('orderModalDate').textContent = dateStr;
      if ($('orderModalPaymentMethod')) $('orderModalPaymentMethod').textContent = order.paymentMethod || '—';
      if ($('orderModalTotalAmount')) $('orderModalTotalAmount').innerHTML = `${esc(order.total || 0)} ج.م${priceWarning(order)}`;

      const statusBadge = $('orderModalStatusBadge');
      if (statusBadge) {
        const statuses = window.MoxConfig?.ORDER_STATUSES || {};
        const stInfo = statuses[order.status || 'pending'] || { label: order.status || 'قيد الانتظار', badgeClass: 'status-pending' };
        statusBadge.textContent = stInfo.label;
        statusBadge.className = `status-pill ${stInfo.badgeClass || 'status-pending'}`;
      }

      const statusSelect = $('orderModalStatusSelect');
      if (statusSelect) {
        statusSelect.value = order.status || 'pending';
        statusSelect.onchange = async () => {
          const newSt = statusSelect.value;
          try {
            if (window.MoxFirebase && typeof window.MoxFirebase.updateOrderStatus === 'function') {
              await window.MoxFirebase.updateOrderStatus(order.id, newSt);
            } else {
              await MoxOrderStore.updateOrderStatus(order.id, newSt);
            }
            order.status = newSt;
            const statuses = window.MoxConfig?.ORDER_STATUSES || {};
            const stInfo = statuses[newSt] || { label: newSt, badgeClass: 'status-pending' };
            if (statusBadge) {
              statusBadge.textContent = stInfo.label;
              statusBadge.className = `status-pill ${stInfo.badgeClass || 'status-pending'}`;
            }
            toast(`تم تحديث حالة الطلب إلى: ${stInfo.label}`);
            await patchCachedOrder(order.id, newSt);
          } catch (e) {
            statusSelect.value = order.status || 'pending';
            toast(`فشل تحديث الحالة: ${e.message}`);
          }
        };
      }

      // Items Table in Modal
      const itemsTbody = $('orderModalItemsBody');
      if (itemsTbody) {
        if (Array.isArray(order.items) && order.items.length > 0) {
          itemsTbody.innerHTML = order.items.map(it => `
            <tr>
              <td><strong>${esc(it.serviceName)}</strong></td>
              <td>${esc(it.planLabel || '—')}<pre dir="auto">${esc((Array.isArray(it.fulfillment) ? it.fulfillment : []).map(f=>f.label+": "+f.value).join("\n"))}</pre></td>
              <td>${esc(it.quantity || 1)}</td>
              <td><strong>${esc(it.price || 0)} ج.م</strong></td>
            </tr>
          `).join('');
        } else {
          itemsTbody.innerHTML = `
            <tr>
              <td><strong>${esc(order.serviceName || 'طلب مخصص')}</strong></td>
              <td>${esc(order.planLabel || '—')}</td>
              <td>1</td>
              <td><strong>${esc(order.total || 0)} ج.م</strong></td>
            </tr>
          `;
        }
      }

      // Receipt in Modal
      const receiptPanel = $('orderModalReceiptPanel');
      if (receiptPanel) {
        if (order.hasReceipt && order.receipt?.dataUrl) {
          receiptPanel.hidden = false;
          if ($('orderModalReceiptImg')) {
            $('orderModalReceiptImg').src = OrderUtils.safeReceiptUrl(order.receipt.dataUrl);
            $('orderModalReceiptImg').onclick = () => {
              activeViewerReceipt = {
                orderId: order.id,
                dataUrl: OrderUtils.safeReceiptUrl(order.receipt.dataUrl),
                fileName: order.receipt.fileName || `receipt-${order.id}.webp`
              };
              if ($('receiptViewerOrderCode')) $('receiptViewerOrderCode').textContent = order.id;
              if ($('receiptViewerImg')) $('receiptViewerImg').src = OrderUtils.safeReceiptUrl(order.receipt.dataUrl);
              $('receiptViewerDialog')?.showModal();
            };
          }
          if ($('orderModalViewReceiptFullBtn')) {
            $('orderModalViewReceiptFullBtn').onclick = () => {
              activeViewerReceipt = {
                orderId: order.id,
                dataUrl: OrderUtils.safeReceiptUrl(order.receipt.dataUrl),
                fileName: order.receipt.fileName || `receipt-${order.id}.webp`
              };
              if ($('receiptViewerOrderCode')) $('receiptViewerOrderCode').textContent = order.id;
              if ($('receiptViewerImg')) $('receiptViewerImg').src = OrderUtils.safeReceiptUrl(order.receipt.dataUrl);
              $('receiptViewerDialog')?.showModal();
            };
          }
        } else {
          receiptPanel.hidden = true;
        }
      }

      // WhatsApp Customer direct button
      const waBtn = $('orderModalWhatsAppCustomerBtn');
      if (waBtn) {
        const phone = order.customerPhone ? OrderUtils.cleanWhatsAppNumber(order.customerPhone) : '';
        if (phone) {
          waBtn.hidden = false;
          const msg = `مرحبًا بك من متجر MOX STORE\nبخصوص طلبك رقم #${order.id}:`.normalize('NFC');
          waBtn.href = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
        } else {
          waBtn.hidden = true;
        }
      }

      // Modal Delete button
      const modalDelBtn = $('orderModalDeleteBtn');
      if (modalDelBtn) {
        modalDelBtn.onclick = async () => {
          if (await confirmAction('حذف الطلب؟', `الطلب ${order.id} والإيصال بتاعه هيتحذفوا نهائيًا ومش هينفع يرجعوا.`, 'حذف الطلب')) {
            if (await deleteOrder(order.id)) closeDialog('orderDetailsDialog');
          }
        };
      }

      $('orderDetailsDialog')?.showModal();
      hydrateIcons();
      return;
    }

    const viewBtn = event.target.closest('[data-order-action="view-receipt"]');
    if (viewBtn) {
      const orderId = viewBtn.dataset.orderId;
      let order = null;
      if (window.MoxFirebase && typeof window.MoxFirebase.getOrder === 'function') {
        order = await window.MoxFirebase.getOrder(orderId);
      }
      if (!order) order = await MoxOrderStore.getOrder(orderId);
      if (!order || !order.receipt?.dataUrl) {
        toast('لم يتم العثور على صورة الإيصال.');
        return;
      }

      activeViewerReceipt = {
        orderId: order.id,
        dataUrl: OrderUtils.safeReceiptUrl(order.receipt.dataUrl),
        fileName: order.receipt.fileName || `receipt-${order.id}.webp`
      };

      if ($('receiptViewerOrderCode')) $('receiptViewerOrderCode').textContent = '#' + order.id;
      if ($('receiptViewerImg')) $('receiptViewerImg').src = OrderUtils.safeReceiptUrl(order.receipt.dataUrl);

      const metaContainer = $('receiptViewerMeta');
      if (metaContainer) {
        metaContainer.innerHTML = `
          <div class="receipt-meta-grid">
            <div><span class="meta-label">تاريخ الطلب:</span> <strong>${esc(orderDate(order))}</strong></div>
            <div><span class="meta-label">إجمالي المبلغ:</span> <strong>${esc(order.total || 0)} ج.م</strong></div>
            <div><span class="meta-label">وسيلة الدفع:</span> <strong>${esc(order.paymentMethod || '—')}</strong></div>
            ${order.customerAccount ? `<div><span class="meta-label">الحساب المستلم:</span> <strong>${esc(order.customerAccount)}</strong></div>` : ''}
            ${order.customerPhone ? `<div><span class="meta-label">هاتف العميل:</span> <strong dir="ltr">${esc(order.customerPhone)}</strong></div>` : ''}
            ${order.transferNumber ? `<div><span class="meta-label">رقم التحويل:</span> <strong dir="ltr">${esc(order.transferNumber)}</strong></div>` : ''}
          </div>
        `;
      }

      $('receiptViewerDialog')?.showModal();
      return;
    }

    const downloadBtn = event.target.closest('[data-order-action="download-receipt"]');
    if (downloadBtn) {
      const orderId = downloadBtn.dataset.orderId;
      let order = null;
      if (window.MoxFirebase && typeof window.MoxFirebase.getOrder === 'function') {
        order = await window.MoxFirebase.getOrder(orderId);
      }
      if (!order) order = await MoxOrderStore.getOrder(orderId);
      if (order && OrderUtils.safeReceiptUrl(order.receipt?.dataUrl)) {
        const link = document.createElement('a');
        link.href = OrderUtils.safeReceiptUrl(order.receipt.dataUrl);
        link.download = order.receipt.fileName || `receipt-${order.id}.webp`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        toast('جاري تنزيل صورة الإيصال...');
      }
      return;
    }

    const delBtn = event.target.closest('[data-order-action="delete-order"]');
    if (delBtn) {
      const orderId = delBtn.dataset.orderId;
      if (await confirmAction('حذف الطلب؟', `الطلب ${orderId} والإيصال بتاعه هيتحذفوا نهائيًا ومش هينفع يرجعوا.`, 'حذف الطلب')) await deleteOrder(orderId);
      return;
    }
  });

  async function deleteOrder(id) {
    try {
      if (typeof window.MoxFirebase?.deleteOrder === 'function') await window.MoxFirebase.deleteOrder(id);
      else await MoxOrderStore.deleteOrder(id);
      await patchCachedOrder(id, null);
      toast(`تم حذف الطلب ${id}.`);
      return true;
    } catch (error) {
      toast(error.message || 'الطلب ما اتحذفش. راجع الاتصال وحاول تاني.');
      return false;
    }
  }

  // Status Filter Change Listener
  $('ordersStatusFilter')?.addEventListener('change', () => {
    renderAdminOrders();
  });

  // Download Receipt from Viewer Dialog
  $('downloadReceiptBtn')?.addEventListener('click', () => {
    if (!activeViewerReceipt) return;
    const link = document.createElement('a');
    link.href = activeViewerReceipt.dataUrl;
    link.download = activeViewerReceipt.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast('جاري تنزيل صورة الإيصال...');
  });

  // Clear All Orders
  $('clearOrdersHistoryBtn')?.addEventListener('click', async () => {
    if (await confirmAction('مسح نسخ الطلبات من الجهاز ده؟', 'الطلبات على السحابة هتفضل زي ما هي في صفحة الطلبات.', 'مسح من الجهاز')) {
      await MoxOrderStore.clearOrders();
      toast('اتمسحت نسخ الطلبات من الجهاز ده.');
    }
  });

  // Orders Search input listener
  $('ordersSearch')?.addEventListener('input', () => {
    renderAdminOrders();
  });

  // --- Settings Form & Auto-Save ---
  let settingsAutoSaveTimer = null;

  function saveSettingsDraft(silent = false) {
    if (!adminOpen || !draft || publishing) return;
    try {
      const next = JSON.parse(JSON.stringify(draft));
      const form = $('settingsForm');
      if (!form) return;
      Object.assign(next.settings, MoxContent.readEditor());
      for (const field of ['storeName', 'tagline', 'whatsapp', 'paymentPhone', 'instapay', 'workingHours', 'facebook', 'instagram', 'tiktok', 'telegram', 'announcement']) {
        if (form.elements[field]) {
          next.settings[field] = form.elements[field].value.trim();
        }
      }
      next.settings.facebookEnabled = Boolean(form.elements.facebookEnabled?.checked);
      next.settings.instagramEnabled = Boolean(form.elements.instagramEnabled?.checked);
      next.settings.tiktokEnabled = Boolean(form.elements.tiktokEnabled?.checked);
      next.settings.telegramEnabled = Boolean(form.elements.telegramEnabled?.checked);

      // Keep paymentMethods in sync with settingsForm updates
      if (Array.isArray(next.paymentMethods)) {
        const vodafone = next.paymentMethods.find(m => m.id === 'vodafone-cash' || m.id.includes('vodafone'));
        if (vodafone && next.settings.paymentPhone) {
          vodafone.number = next.settings.paymentPhone;
        }
        const insta = next.paymentMethods.find(m => m.id === 'instapay' || m.id.includes('insta'));
        if (insta && next.settings.instapay) {
          insta.number = next.settings.instapay;
        }
      }
      draft = CatalogParser.validate(next);
      settingsDirty = false;
      saveDraft();
      if (!silent) {
        renderAdmin();
        toast('تم حفظ الإعدادات في المسودة بنجاح.');
      }
    } catch (error) {
      if (!silent) showAdminMessage(error.message);
    }
  }

  $('settingsForm')?.addEventListener('input', () => {
    settingsDirty = true;
    clearTimeout(settingsAutoSaveTimer);
    settingsAutoSaveTimer = setTimeout(() => {
      saveSettingsDraft(true);
    }, 700);
  });

  $('settingsForm')?.addEventListener('change', () => {
    settingsDirty = true;
    saveSettingsDraft(true);
  });

  $('settingsForm')?.addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(settingsAutoSaveTimer);
    saveSettingsDraft(false);
  });

  // --- Service Editor ---
  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  // --- Service Editor & Professional Package Management ---
  let currentEditorPlans = [];
  let currentPlanFilterGroup = 'all';
  let currentPlanFilterStatus = 'all';
  let currentPlanSearchQuery = '';
  let editingPlanModalId = null;
  let masterPlanEditingRef = null; // { serviceId, planId } when editing from master table
  let editorInitialSnapshot = '';

  function updateStickyBar() {
    const dot = $('stickyChangeDot');
    const text = $('stickyChangeText');
    if (!dot || !text) return;

    const form = $('serviceForm');
    let unsavedCount = 0;

    let initObj = null;
    try { initObj = JSON.parse(editorInitialSnapshot || '{}'); } catch (_) {}

    if (initObj) {
      if ((form?.elements.name?.value || '') !== (initObj.name || '')) unsavedCount++;
      if ((form?.elements.category?.value || '') !== (initObj.category || '')) unsavedCount++;
      if ((form?.elements.image?.value || '') !== (initObj.image || '')) unsavedCount++;
      if (Boolean(form?.elements.featured?.checked) !== Boolean(initObj.featured)) unsavedCount++;

      const initPlans = initObj.plans || [];
      if (initPlans.length !== currentEditorPlans.length) {
        unsavedCount += Math.abs(currentEditorPlans.length - initPlans.length);
      } else {
        const diffPlans = currentEditorPlans.filter((p, i) => {
          const orig = initPlans[i];
          if (!orig) return true;
          return orig.label !== p.label || orig.price !== p.price || orig.originalPrice !== p.originalPrice || orig.available !== p.available || orig.group !== p.group;
        });
        unsavedCount += diffPlans.length;
      }
    }

    if (editorDirty && unsavedCount === 0) unsavedCount = 1;

    if (unsavedCount > 0) {
      dot.classList.add('dirty');
      let countStr = `${unsavedCount} تعديل غير محفوظ`;
      if (unsavedCount === 1) countStr = 'تعديل واحد غير محفوظ';
      else if (unsavedCount === 2) countStr = 'تعديلان غير محفوظين';
      else if (unsavedCount >= 3 && unsavedCount <= 10) countStr = `${unsavedCount} تعديلات غير محفوظة`;
      text.textContent = countStr;
    } else {
      dot.classList.remove('dirty');
      text.textContent = 'لا توجد تعديلات غير محفوظة';
    }
  }

  function updateImagePreview() {
    const form = $('serviceForm');
    if (!form) return;

    const desktopPreviewContainer = $('imagePreview');
    const mobilePreviewContainer = $('mobileImagePreview');
    const mobileSameCardContainer = $('mobileSameCardPreview');
    const desktopPromptEl = $('editorDropzonePrompt');
    const mobilePromptEl = $('editorMobileDropzonePrompt');

    const imgVal = form.elements.image?.value?.trim() || '';
    const mobileImgVal = form.elements.mobileImage?.value?.trim() || '';
    const badgeVal = form.elements.badge?.value?.trim() || '';
    const serviceName = form.elements.name?.value?.trim() || 'اسم الخدمة';

    // 1. Desktop Image Preview
    if (desktopPreviewContainer) {
      if (imgVal) {
        if (desktopPromptEl) desktopPromptEl.hidden = true;
        desktopPreviewContainer.hidden = false;
        desktopPreviewContainer.innerHTML = `
          <div class="admin-image-preview-banner">
            <img src="${esc(imgVal)}" alt="معاينة بانر الكمبيوتر" loading="lazy" decoding="async" data-preview-image>
            ${badgeVal ? `<span class="preview-badge-overlay">${esc(badgeVal)}</span>` : ''}
          </div>
          <div class="admin-image-preview-meta">
            <span class="preview-helper-text">
              <i data-icon="check-circle" style="color:#16a34a;width:14px;height:14px;"></i>
              معاينة حية للكمبيوتر: نسبة 2:1 مطابقة لكروت الشاشات الكبيرة
            </span>
            <button type="button" id="removeImageBtn" class="button button-outline small danger-text">حذف صورة الكمبيوتر</button>
          </div>
        `;
        hydrateIcons(desktopPreviewContainer);
        $('removeImageBtn')?.addEventListener('click', () => {
          if (form.elements.image) form.elements.image.value = '';
          desktopPreviewContainer.hidden = true;
          desktopPreviewContainer.innerHTML = '';
          if (desktopPromptEl) desktopPromptEl.hidden = false;
          editorDirty = true;
          updateStickyBar();
          updateImagePreview();
        });
      } else {
        if (desktopPromptEl) desktopPromptEl.hidden = false;
        desktopPreviewContainer.hidden = true;
        desktopPreviewContainer.innerHTML = '';
      }
    }

    // 2. Mobile Image Preview (Custom Mode)
    if (mobilePreviewContainer) {
      if (mobileImgVal) {
        if (mobilePromptEl) mobilePromptEl.hidden = true;
        mobilePreviewContainer.hidden = false;
        mobilePreviewContainer.innerHTML = `
          <div class="mobile-mock-card" style="margin: 0 auto; max-width: 170px;">
            <div class="mobile-mock-visual">
              <img src="${esc(mobileImgVal)}" alt="معاينة كارت الموبايل" loading="lazy" data-preview-image>
            </div>
            <div class="mobile-mock-body">
              <div class="mobile-mock-title" dir="auto">${esc(serviceName)}</div>
              <div class="mobile-mock-price">مثل كارت ببجي تمامًا ⭐</div>
            </div>
          </div>
          <div class="admin-image-preview-meta" style="justify-content:center;margin-top:10px;">
            <span class="preview-helper-text" style="color:#10b981;">
              <i data-icon="check-circle" style="width:14px;height:14px;"></i>
              صورة مخصصة للهاتف: 1:1 مربعة مجهزة
            </span>
            <button type="button" id="removeMobileImageBtn" class="button button-outline small danger-text">حذف صورة الهاتف</button>
          </div>
        `;
        hydrateIcons(mobilePreviewContainer);
        $('removeMobileImageBtn')?.addEventListener('click', () => {
          if (form.elements.mobileImage) form.elements.mobileImage.value = '';
          mobilePreviewContainer.hidden = true;
          mobilePreviewContainer.innerHTML = '';
          if (mobilePromptEl) mobilePromptEl.hidden = false;
          editorDirty = true;
          updateStickyBar();
          updateImagePreview();
        });
      } else {
        if (mobilePromptEl) mobilePromptEl.hidden = false;
        mobilePreviewContainer.hidden = true;
        mobilePreviewContainer.innerHTML = '';
      }
    }

    // 3. Mobile Same Image Preview (Inheriting Desktop Image)
    if (mobileSameCardContainer) {
      if (imgVal) {
        mobileSameCardContainer.style.display = 'block';
        mobileSameCardContainer.innerHTML = `
          <div class="mobile-mock-card" style="margin: 0 auto; max-width: 170px;">
            <div class="mobile-mock-visual">
              <img src="${esc(imgVal)}" alt="معاينة الهاتف بصورة الكمبيوتر" loading="lazy">
            </div>
            <div class="mobile-mock-body">
              <div class="mobile-mock-title" dir="auto">${esc(serviceName)}</div>
              <div style="font-size:10.5px;color:#94a3b8;line-height:1.3;">تُعرض تلقائيًا بنمط كارت ببجي</div>
            </div>
          </div>
        `;
      } else {
        mobileSameCardContainer.style.display = 'block';
        mobileSameCardContainer.innerHTML = `
          <div style="padding:16px 12px;text-align:center;color:#94a3b8;font-size:12px;border:1px dashed rgba(255,255,255,0.12);border-radius:10px;background:rgba(0,0,0,0.2);">
            <div style="font-size:22px;margin-bottom:6px;">📱</div>
            <p style="margin:0 0 4px;font-weight:600;color:#fff;">لم يتم تعيين صورة حتى الآن</p>
            <span style="font-size:11px;">سيظهر لزوار الهاتف شكل الأيقونة الكلاسيكية أو شعار الماركة الرسمي مع تدرج لوني فخم.</span>
          </div>
        `;
      }
    }
  }

  function renderEditorPlansTable() {
    const tbody = $('editorPlansTableBody');
    const emptyNotice = $('editorPlansEmptyState');
    const countBadge = $('editorPlanCountBadge');
    if (!tbody) return;

    if (countBadge) {
      countBadge.textContent = `${currentEditorPlans.length} عرض`;
    }

    // Extract unique groups for filter dropdown and datalist
    const groups = [...new Set(currentEditorPlans.map(p => p.group || 'العروض'))].filter(Boolean);
    const groupFilter = $('editorPlanGroupFilter');
    if (groupFilter) {
      const currentSelected = groupFilter.value;
      groupFilter.innerHTML = '<option value="all">كل المجموعات</option>' +
        groups.map(g => `<option value="${esc(g)}" ${g === currentSelected ? 'selected' : ''}>${esc(g)}</option>`).join('');
    }

    const datalist = $('planGroupDatalist');
    if (datalist) {
      datalist.innerHTML = groups.map(g => `<option value="${esc(g)}">`).join('');
    }

    // Filter plans
    const q = (currentPlanSearchQuery || '').toLowerCase().trim();
    const filtered = currentEditorPlans.filter(p => {
      if (currentPlanFilterGroup !== 'all' && (p.group || 'العروض') !== currentPlanFilterGroup) return false;
      if (currentPlanFilterStatus === 'active' && !p.available) return false;
      if (currentPlanFilterStatus === 'inactive' && p.available) return false;
      if (q) {
        const matchLabel = (p.label || '').toLowerCase().includes(q);
        const matchNote = (p.note || '').toLowerCase().includes(q);
        const matchGroup = (p.group || '').toLowerCase().includes(q);
        const matchPrice = String(p.price || '').includes(q);
        if (!matchLabel && !matchNote && !matchGroup && !matchPrice) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      if (emptyNotice) emptyNotice.hidden = false;
      return;
    }

    if (emptyNotice) emptyNotice.hidden = true;

    tbody.innerHTML = filtered.map(p => {
      const hasDiscount = p.originalPrice && p.originalPrice > p.price;
      const savings = hasDiscount ? Math.round(p.originalPrice - p.price) : 0;
      const discountPct = hasDiscount ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100) : 0;

      return `
        <tr data-plan-id="${esc(p.id)}">
          <td data-label="اسم العرض">
            <div class="plan-col-label">
              <span>${esc(p.label)}</span>
              ${p.note ? `<span class="plan-col-note">${esc(p.note)}</span>` : ''}
            </div>
          </td>
          <td data-label="السعر الحالي">
            <span class="plan-price-num">${money(p.price)}</span>
            <span class="plan-currency">ج.م</span>
          </td>
          <td data-label="قبل الخصم">
            ${hasDiscount ? `
              <span class="plan-old-price-del">${money(p.originalPrice)} ج.م</span>
              <span class="badge-saving">وفر ${savings} (${discountPct}%)</span>
            ` : '<span class="empty-table-value" style="color:#94a3b8;">—</span>'}
          </td>
          <td data-label="المجموعة">
            <span class="group-tag-pill">${esc(p.group || 'العروض')}</span>
          </td>
          <td data-label="الحالة">
            <button type="button" class="admin-state is-${p.available ? 'on' : 'off'}" data-toggle-plan="${esc(p.id)}" title="اضغط لتغيير التوفر">${p.available ? 'متاح' : 'غير متاح'}</button>
          </td>
          <td class="actions-cell">
            <div class="plan-actions-group">
              <button type="button" class="table-action-btn edit-btn" data-edit-plan="${esc(p.id)}" title="تعديل العرض" aria-label="تعديل العرض">
                ${icon('edit-3')}
              </button>
              <button type="button" class="table-action-btn duplicate-btn" data-duplicate-plan="${esc(p.id)}" title="تكرار العرض" aria-label="تكرار العرض">
                ${icon('copy')}
              </button>
              <button type="button" class="table-action-btn delete-btn" data-delete-plan="${esc(p.id)}" title="حذف العرض" aria-label="حذف العرض">
                ${icon('trash-2')}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    hydrateIcons(tbody);
  }

  function openPlanModal(plan, masterRef = null) {
    editingPlanModalId = plan ? plan.id : null;
    masterPlanEditingRef = masterRef; // when editing from master pricing table

    $('planDialogTitle').textContent = plan ? `تعديل عرض: ${plan.label}` : 'إضافة عرض جديد';
    $('planLabelInput').value = plan?.label || '';
    $('planPriceInput').value = plan?.price !== undefined ? plan.price : '';
    $('planOriginalPriceInput').value = (plan?.originalPrice && plan.originalPrice > 0) ? plan.originalPrice : '';
    $('planGroupInput').value = plan?.group || (currentEditorPlans[0]?.group || 'العروض');
    $('planNoteInput').value = plan?.note || '';
    $('planAvailableInput').checked = plan ? Boolean(plan.available) : true;
    window.MoxCare?.loadPlanEditor(plan);

    $('planDialog').showModal();
    $('planLabelInput').focus();
  }

  function openEditor(id) {
    if (!adminOpen || !draft || publishing) return;
    const existing = draft.services.find(s => s.id === id);
    editingServiceId = existing?.id || null;

    const service = existing || {
      id: newId('service'),
      name: '',
      category: draft.categories[0]?.id || 'games',
      description: '',
      mark: 'MOX',
      badge: '',
      icon: 'globe',
      image: '',
      color: 'red',
      visible: true,
      featured: false,
      aliases: '',
      notes: [],
      plans: []
    };

    const form = $('serviceForm');
    $('editorTitle').textContent = existing ? `تعديل خدمة: ${existing.name}` : 'إضافة خدمة جديدة';

    // Categories dropdown
    $('editorCategory').innerHTML = draft.categories.map(c => `
      <option value="${esc(c.id)}" ${service.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>
    `).join('');

    // Icons dropdown
    const iconLabels = Config.ICON_LABELS || {};
    $('editorIcon').innerHTML = Object.entries(iconLabels).map(([val, label]) => `
      <option value="${val}" ${service.icon === val ? 'selected' : ''}>${label}</option>
    `).join('');

    // Colors dropdown
    const colorLabels = Config.COLOR_LABELS || {};
    $('editorColor').innerHTML = Object.entries(colorLabels).map(([val, label]) => `
      <option value="${val}" ${service.color === val ? 'selected' : ''}>${label}</option>
    `).join('');

    for (const field of ['name', 'category', 'description', 'mark', 'badge', 'color', 'icon', 'aliases']) {
      if (form.elements[field]) form.elements[field].value = service[field] || '';
    }

    MoxCheckout.loadEditor(service);
    form.elements.image.value = service.image || '';
    if (form.elements.mobileImage) form.elements.mobileImage.value = service.mobileImage || '';
    if (form.elements.mobileShowWordmark) form.elements.mobileShowWordmark.checked = service.mobileShowWordmark !== false;

    // Reset media studio tabs to desktop tab by default
    $('tabMediaDesktop')?.click();

    // Configure mobile image mode radio
    if (service.mobileImage) {
      if ($('mobileImageModeCustom')) $('mobileImageModeCustom').checked = true;
      if ($('mobileCustomDropzoneWrap')) $('mobileCustomDropzoneWrap').style.display = 'block';
      if ($('mobileSameImagePreviewWrap')) $('mobileSameImagePreviewWrap').style.display = 'none';
    } else {
      if ($('mobileImageModeSame')) $('mobileImageModeSame').checked = true;
      if ($('mobileCustomDropzoneWrap')) $('mobileCustomDropzoneWrap').style.display = 'none';
      if ($('mobileSameImagePreviewWrap')) $('mobileSameImagePreviewWrap').style.display = 'block';
    }

    let statusVal = 'visible';
    if (!service.visible || service.status === 'hidden') {
      statusVal = 'hidden';
    } else if (service.available === false || service.status === 'unavailable') {
      statusVal = 'unavailable';
    }
    if (form.elements.serviceStatus) {
      form.elements.serviceStatus.value = statusVal;
    }
    if (form.elements.featured) {
      form.elements.featured.checked = Boolean(service.featured);
    }
    form.elements.notes.value = (service.notes || []).join('\n');
    form.querySelectorAll('.editor-section').forEach(section => { section.open = false; });

    // Initialize plans state
    currentEditorPlans = (service.plans || []).map(p => ({ ...p }));
    currentPlanFilterGroup = 'all';
    currentPlanFilterStatus = 'all';
    currentPlanSearchQuery = '';
    if ($('editorPlanSearch')) $('editorPlanSearch').value = '';
    if ($('editorPlanGroupFilter')) $('editorPlanGroupFilter').value = 'all';
    if ($('editorPlanStatusFilter')) $('editorPlanStatusFilter').value = 'all';

    // Render live dual-device image previews
    updateImagePreview();

    // Render compact plans table
    renderEditorPlansTable();

    if ($('editorError')) $('editorError').hidden = true;
    if ($('deleteServiceButton')) $('deleteServiceButton').hidden = !existing;
    if ($('cloneServiceButton')) $('cloneServiceButton').hidden = !existing;

    editorDirty = false;
    editorInitialSnapshot = JSON.stringify({
      name: service.name,
      category: service.category,
      image: service.image,
      mobileImage: service.mobileImage,
      mobileShowWordmark: service.mobileShowWordmark,
      visible: service.visible,
      featured: service.featured,
      plans: currentEditorPlans
    });
    updateStickyBar();

    $('editorDialog').showModal();
  }

  $('addServiceButton')?.addEventListener('click', () => openEditor(null));

  // Package Management Event Delegation inside Editor Dialog
  $('editorPlansTableBody')?.addEventListener('click', async event => {
    const toggleBtn = event.target.closest('[data-toggle-plan]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.togglePlan;
      const plan = currentEditorPlans.find(p => p.id === id);
      if (plan) {
        plan.available = !plan.available;
        editorDirty = true;
        renderEditorPlansTable();
        updateStickyBar();
        toast(`تم تحويل عرض "${plan.label}" إلى ${plan.available ? 'متاح' : 'غير متاح'}.`);
      }
      return;
    }

    const editBtn = event.target.closest('[data-edit-plan]');
    if (editBtn) {
      const id = editBtn.dataset.editPlan;
      const plan = currentEditorPlans.find(p => p.id === id);
      if (plan) openPlanModal(plan);
      return;
    }

    const dupBtn = event.target.closest('[data-duplicate-plan]');
    if (dupBtn) {
      const id = dupBtn.dataset.duplicatePlan;
      const plan = currentEditorPlans.find(p => p.id === id);
      if (plan) {
        const clone = {
          ...JSON.parse(JSON.stringify(plan)),
          id: newId('plan'),
          label: `${plan.label} (نسخة)`
        };
        currentEditorPlans.push(clone);
        editorDirty = true;
        renderEditorPlansTable();
        updateStickyBar();
        toast(`تم تكرار عرض "${clone.label}".`);
      }
      return;
    }

    const delBtn = event.target.closest('[data-delete-plan]');
    if (delBtn) {
      const id = delBtn.dataset.deletePlan;
      const plan = currentEditorPlans.find(p => p.id === id);
      if (plan) {
        if (await confirmAction('حذف العرض؟', `هل أنت متأكد من حذف عرض "${plan.label}" نهائيًا؟`, 'حذف العرض')) {
          currentEditorPlans = currentEditorPlans.filter(p => p.id !== id);
          editorDirty = true;
          renderEditorPlansTable();
          updateStickyBar();
          toast(`تم حذف عرض "${plan.label}".`);
        }
      }
      return;
    }
  });

  // Add Plan Button
  $('addPlanButton')?.addEventListener('click', () => openPlanModal(null));

  // Search & Filter listeners for Service Editor Plans
  $('editorPlanSearch')?.addEventListener('input', event => {
    currentPlanSearchQuery = event.target.value;
    renderEditorPlansTable();
  });
  $('editorPlanGroupFilter')?.addEventListener('change', event => {
    currentPlanFilterGroup = event.target.value;
    renderEditorPlansTable();
  });
  $('editorPlanStatusFilter')?.addEventListener('change', event => {
    currentPlanFilterStatus = event.target.value;
    renderEditorPlansTable();
  });

  // Package Modal (planDialog) Form Submission
  $('planForm')?.addEventListener('submit', event => {
    event.preventDefault();
    const label = $('planLabelInput').value.trim();
    const price = Number($('planPriceInput').value);
    const origVal = $('planOriginalPriceInput').value.trim();
    const originalPrice = origVal ? Number(origVal) : null;
    const group = $('planGroupInput').value.trim() || 'العروض';
    const note = $('planNoteInput').value.trim();
    const available = $('planAvailableInput').checked;
    const details = window.MoxCare?.readPlanEditor() || {};

    if (!label) {
      toast('يرجى كتابة اسم العرض.');
      return;
    }
    if (isNaN(price) || price <= 0) {
      toast('يرجى كتابة سعر صحيح أكبر من صفر.');
      return;
    }
    if (originalPrice !== null && (isNaN(originalPrice) || originalPrice <= 0)) {
      toast('السعر قبل الخصم يجب أن يكون رقمًا موجبًا.');
      return;
    }

    // If editing from Master Pricing Table
    if (masterPlanEditingRef) {
      const { serviceId, planId } = masterPlanEditingRef;
      const srv = draft.services.find(s => s.id === serviceId);
      if (srv) {
        const pIdx = srv.plans.findIndex(p => p.id === planId);
        if (pIdx !== -1) {
          srv.plans[pIdx] = { ...srv.plans[pIdx], label, price, originalPrice, group, note, available, details };
          saveDraft();
          renderMasterPlansTable();
          renderAdmin();
          toast(`تم تعديل عرض "${label}" بنجاح.`);
        }
      }
      masterPlanEditingRef = null;
      closeDialog('planDialog');
      return;
    }

    // Editing inside Service Editor
    if (editingPlanModalId) {
      const idx = currentEditorPlans.findIndex(p => p.id === editingPlanModalId);
      if (idx !== -1) {
        currentEditorPlans[idx] = {
          ...currentEditorPlans[idx],
          label,
          price,
          originalPrice,
          group,
          note,
          available,
          details
        };
      }
      toast(`تم تعديل عرض "${label}" بنجاح.`);
    } else {
      const newPlan = {
        id: newId('plan'),
        label,
        price,
        originalPrice,
        group,
        note,
        available,
        details
      };
      currentEditorPlans.push(newPlan);
      toast(`تمت إضافة عرض "${label}" بنجاح.`);
    }

    editorDirty = true;
    closeDialog('planDialog');
    renderEditorPlansTable();
    updateStickyBar();
  });

  $('cancelPlanBtn')?.addEventListener('click', () => closeDialog('planDialog'));
  $('cancelPlanBtnTop')?.addEventListener('click', () => closeDialog('planDialog'));

  // Service Form Change & Input Listeners
  $('serviceForm')?.addEventListener('input', () => {
    editorDirty = true;
    updateStickyBar();
    updateImagePreview();
  });
  $('serviceForm')?.addEventListener('change', () => {
    editorDirty = true;
    updateStickyBar();
    updateImagePreview();
  });

  // Dual-Device Media Studio: Desktop vs Mobile Tab Switching
  $('tabMediaDesktop')?.addEventListener('click', () => {
    $('tabMediaDesktop')?.classList.add('active');
    $('tabMediaDesktop')?.setAttribute('aria-selected', 'true');
    $('tabMediaMobile')?.classList.remove('active');
    $('tabMediaMobile')?.setAttribute('aria-selected', 'false');
    if ($('mediaBoxDesktop')) $('mediaBoxDesktop').hidden = false;
    if ($('mediaBoxMobile')) $('mediaBoxMobile').hidden = true;
  });

  $('tabMediaMobile')?.addEventListener('click', () => {
    $('tabMediaMobile')?.classList.add('active');
    $('tabMediaMobile')?.setAttribute('aria-selected', 'true');
    $('tabMediaDesktop')?.classList.remove('active');
    $('tabMediaDesktop')?.setAttribute('aria-selected', 'false');
    if ($('mediaBoxMobile')) $('mediaBoxMobile').hidden = false;
    if ($('mediaBoxDesktop')) $('mediaBoxDesktop').hidden = true;
    updateImagePreview();
  });

  // Mobile image mode radios
  $('mobileImageModeSame')?.addEventListener('change', () => {
    if ($('mobileCustomDropzoneWrap')) $('mobileCustomDropzoneWrap').style.display = 'none';
    if ($('mobileSameImagePreviewWrap')) $('mobileSameImagePreviewWrap').style.display = 'block';
    if ($('editorMobileImage')) $('editorMobileImage').value = '';
    editorDirty = true;
    updateStickyBar();
    updateImagePreview();
  });

  $('mobileImageModeCustom')?.addEventListener('change', () => {
    if ($('mobileCustomDropzoneWrap')) $('mobileCustomDropzoneWrap').style.display = 'block';
    if ($('mobileSameImagePreviewWrap')) $('mobileSameImagePreviewWrap').style.display = 'none';
    updateImagePreview();
  });

  // Image Auto-Compression on file upload with 2:1 ratio for Desktop
  async function processEditorImageFile(file) {
    if (!file) return;
    try {
      toast('جارٍ قص وتوسيط وضغط الصورة للنسبة 2:1 تلقائيًا...');
      const compressedDataUrl = await ImageUtils.compressAndResize(file, { targetRatio: 2.0, targetWidth: 800 });
      $('editorImage').value = compressedDataUrl;
      updateImagePreview();
      editorDirty = true;
      updateStickyBar();
      toast('تم ضغط الصورة وتحويلها لبانر 2:1 بنجاح.');
    } catch (err) {
      toast('خطأ في معالجة صورة الكمبيوتر: ' + err.message);
    }
  }

  $('editorImageFile')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await processEditorImageFile(file);
  });

  const editorDropzone = $('editorImageDropzone');
  if (editorDropzone) {
    editorDropzone.addEventListener('click', e => {
      if (e.target.closest('button, input')) return;
      $('editorImageFile')?.click();
    });
    ['dragenter', 'dragover'].forEach(evName => {
      editorDropzone.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        editorDropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(evName => {
      editorDropzone.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        editorDropzone.classList.remove('drag-over');
      });
    });
    editorDropzone.addEventListener('drop', async e => {
      const file = e.dataTransfer?.files?.[0];
      if (file) await processEditorImageFile(file);
    });
  }

  // Image Auto-Compression on file upload with 1:1 ratio for Mobile
  async function processEditorMobileImageFile(file) {
    if (!file) return;
    try {
      toast('جارٍ قص وتوسيط وضغط صورة الهاتف بنسبة 1:1 مربعة تلقائيًا...');
      const compressedDataUrl = await ImageUtils.compressAndResize(file, { targetRatio: 1.0, targetWidth: 500 });
      if ($('editorMobileImage')) $('editorMobileImage').value = compressedDataUrl;
      updateImagePreview();
      editorDirty = true;
      updateStickyBar();
      toast('تم ضغط صورة الهاتف وتجهيزها بنسبة 1:1 ككارت هيرو بنجاح.');
    } catch (err) {
      toast('خطأ في معالجة صورة الهاتف: ' + err.message);
    }
  }

  $('editorMobileImageFile')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await processEditorMobileImageFile(file);
  });

  const editorMobileDropzone = $('editorMobileImageDropzone');
  if (editorMobileDropzone) {
    editorMobileDropzone.addEventListener('click', e => {
      if (e.target.closest('button, input')) return;
      $('editorMobileImageFile')?.click();
    });
    ['dragenter', 'dragover'].forEach(evName => {
      editorMobileDropzone.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        editorMobileDropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(evName => {
      editorMobileDropzone.addEventListener(evName, e => {
        e.preventDefault();
        e.stopPropagation();
        editorMobileDropzone.classList.remove('drag-over');
      });
    });
    editorMobileDropzone.addEventListener('drop', async e => {
      const file = e.dataTransfer?.files?.[0];
      if (file) await processEditorMobileImageFile(file);
    });
  }

  // The editor has no inputs for the guide (features, steps, questions), so saving must carry it over.
  function editedServiceGuide() {
    const guide = draft?.services.find(s => s.id === editingServiceId)?.guide;
    return guide ? { guide: JSON.parse(JSON.stringify(guide)) } : {};
  }

  // Preview Service / Changes Button in Sticky Save Bar
  $('previewServiceBtn')?.addEventListener('click', () => {
    const form = $('serviceForm');
    const tempService = {
      id: editingServiceId || 'preview-temp-service',
      fulfillment: MoxCheckout.readEditor(),
      name: form?.elements.name?.value.trim() || 'معاينة الخدمة',
      category: form?.elements.category?.value || 'games',
      description: form?.elements.description?.value.trim() || '',
      mark: form?.elements.mark?.value.trim() || 'MOX',
      badge: form?.elements.badge?.value.trim() || '',
      icon: form?.elements.icon?.value || 'globe',
      color: form?.elements.color?.value || 'red',
      image: form?.elements.image?.value.trim() || '',
      mobileImage: form?.elements.mobileImage?.value.trim() || '',
      mobileShowWordmark: false,
      visible: true,
      featured: Boolean(form?.elements.featured?.checked),
      plans: currentEditorPlans.length > 0 ? currentEditorPlans : [
        { id: 'temp-1', label: 'عرض تجريبي للمعاينة', price: 99, group: 'العروض', available: true }
      ],
      ...editedServiceGuide()
    };
    openService(tempService);
  });

  // Service Form Submission (Save All Changes)
  // A required field inside a folded section cannot show its message, so open the section first.
  $('serviceForm')?.addEventListener('invalid', event => {
    const section = event.target.closest('details');
    if (section) section.open = true;
  }, true);
  $('serviceForm')?.addEventListener('submit', event => {
    event.preventDefault();
    if (!adminOpen || !draft || publishing) return;

    try {
      const form = $('serviceForm');
      const service = {
        id: editingServiceId || newId('service')
      };

      for (const field of ['name', 'category', 'description', 'mark', 'badge', 'icon', 'color', 'image', 'mobileImage', 'aliases']) {
        service[field] = form.elements[field]?.value.trim() || '';
      }
      if ($('mobileImageModeSame')?.checked) {
        service.mobileImage = '';
      }
      for (const [field, label] of [['image', 'الكمبيوتر'], ['mobileImage', 'الهاتف']]) {
        if (service[field] && !ImageUtils.sanitizeUrl(service[field])) {
          throw new Error(`صورة ${label}: استخدم رابط HTTPS صالحًا أو مسار صورة داخل assets/، أو ارفع الصورة من جهازك.`);
        }
      }
      service.mobileShowWordmark = false;
      const st = form.elements.serviceStatus?.value || 'visible';
      service.visible = st !== 'hidden';
      service.available = st === 'visible';
      service.status = st;
      service.featured = Boolean(form.elements.featured?.checked);

      service.fulfillment = MoxCheckout.readEditor();
      service.notes = form.elements.notes.value.split('\n').map(n => n.trim()).filter(Boolean);
      service.plans = JSON.parse(JSON.stringify(currentEditorPlans));
      Object.assign(service, editedServiceGuide());

      const next = JSON.parse(JSON.stringify(draft));
      const index = next.services.findIndex(s => s.id === editingServiceId);
      if (index >= 0) {
        next.services[index] = service;
      } else {
        next.services.unshift(service);
      }

      draft = CatalogParser.validate(next);
      editorDirty = false;
      saveDraft();
      renderAdmin();
      renderStore();
      closeDialog('editorDialog');
      toast('تم حفظ الخدمة والعروض في المسودة بنجاح.');
    } catch (error) {
      if ($('editorError')) {
        $('editorError').textContent = error.message;
        $('editorError').hidden = false;
      }
    }
  });

  // Duplicate / Clone Service Button
  $('cloneServiceButton')?.addEventListener('click', async () => {
    if (!editingServiceId || !draft) return;
    if (await confirmAction('نسخ هذه الخدمة كخدمة جديدة؟', 'سيتم إنشاء نسخة مطابقة بمعرّف جديد لتسهيل إضافة خدمات متشابهة.', 'نسخ الخدمة')) {
      const form = $('serviceForm');
      const clonedId = newId('service');
      const service = {
        id: clonedId,
        fulfillment: MoxCheckout.readEditor(),
        name: form.elements.name.value.trim() + ' (نسخة)',
        category: form.elements.category.value,
        description: form.elements.description.value.trim(),
        mark: form.elements.mark.value.trim(),
        badge: form.elements.badge?.value.trim() || '',
        icon: form.elements.icon.value,
        color: form.elements.color.value,
        image: form.elements.image.value.trim(),
        aliases: form.elements.aliases?.value.trim() || '',
        visible: false,
        featured: false,
        notes: form.elements.notes.value.split('\n').map(n => n.trim()).filter(Boolean),
        plans: currentEditorPlans.map(p => ({
          ...JSON.parse(JSON.stringify(p)),
          id: newId('plan')
        })),
        ...editedServiceGuide()
      };

      const next = JSON.parse(JSON.stringify(draft));
      next.services.unshift(service);
      draft = CatalogParser.validate(next);
      editorDirty = false;
      saveDraft();
      renderAdmin();
      closeDialog('editorDialog');
      toast('تم نسخ الخدمة بنجاح كمسودة جديدة.');
    }
  });

  // Delete Service Button
  $('deleteServiceButton')?.addEventListener('click', async () => {
    if (!editingServiceId || publishing) return;
    if (await confirmAction('حذف الخدمة بالكامل؟', 'ستُحذف الخدمة وجميع عروضها من المسودة. يمكنك إخفاؤها بدلاً من حذفها بإلغاء «تظهر في المتجر».', 'حذف الخدمة')) {
      draft.services = draft.services.filter(s => s.id !== editingServiceId);
      editorDirty = false;
      saveDraft();
      renderAdmin();
      closeDialog('editorDialog');
      toast('تم حذف الخدمة من المسودة.');
    }
  });

  // --- Master Pricing View (Storewide All Packages & Prices) ---

  function renderMasterPlansTable() {
    const tbody = $('masterPlansTableBody');
    const emptyNotice = $('masterPlansEmptyNotice');
    if (!tbody || !draft) return;

    // Populate Category Filter dropdown
    const catSelect = $('masterPlanCategoryFilter');
    if (catSelect) {
      const currVal = catSelect.value;
      catSelect.innerHTML = '<option value="all">كل الأقسام</option>' +
        (draft.categories || []).map(c => `<option value="${esc(c.id)}" ${c.id === currVal ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    }

    // Populate Service Filter dropdown
    const srvSelect = $('masterPlanServiceFilter');
    if (srvSelect) {
      const srvs = masterPlanCatFilter === 'all'
        ? draft.services
        : draft.services.filter(s => s.category === masterPlanCatFilter);
      const currVal = srvSelect.value;
      srvSelect.innerHTML = '<option value="all">كل الخدمات</option>' +
        srvs.map(s => `<option value="${esc(s.id)}" ${s.id === currVal ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    }

    // Collect all plans with parent service reference
    const allItems = [];
    (draft.services || []).forEach(srv => {
      const cat = (draft.categories || []).find(c => c.id === srv.category)?.name || srv.category;
      (srv.plans || []).forEach(plan => {
        allItems.push({ plan, service: srv, categoryName: cat });
      });
    });

    const q = (masterPlanSearchQuery || '').toLowerCase().trim();
    const filtered = allItems.filter(item => {
      if (masterPlanCatFilter !== 'all' && item.service.category !== masterPlanCatFilter) return false;
      if (masterPlanSrvFilter !== 'all' && item.service.id !== masterPlanSrvFilter) return false;
      if (masterPlanStatusFilter === 'active' && !item.plan.available) return false;
      if (masterPlanStatusFilter === 'inactive' && item.plan.available) return false;
      if (q) {
        const matchLabel = (item.plan.label || '').toLowerCase().includes(q);
        const matchSrv = (item.service.name || '').toLowerCase().includes(q);
        const matchGroup = (item.plan.group || '').toLowerCase().includes(q);
        const matchCat = (item.categoryName || '').toLowerCase().includes(q);
        if (!matchLabel && !matchSrv && !matchGroup && !matchCat) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      if (emptyNotice) emptyNotice.hidden = false;
      return;
    }

    if (emptyNotice) emptyNotice.hidden = true;

    tbody.innerHTML = filtered.map(item => {
      const p = item.plan;
      const s = item.service;
      const hasDiscount = p.originalPrice && p.originalPrice > p.price;
      const savings = hasDiscount ? Math.round(p.originalPrice - p.price) : 0;
      const discountPct = hasDiscount ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100) : 0;

      return `
        <tr data-service-id="${esc(s.id)}" data-plan-id="${esc(p.id)}">
          <td data-label="اسم العرض">
            <div class="plan-col-label">
              <span>${esc(p.label)}</span>
              ${p.note ? `<span class="plan-col-note">${esc(p.note)}</span>` : ''}
            </div>
          </td>
          <td data-label="الخدمة">
            <button type="button" class="text-button" data-master-opensrv="${esc(s.id)}" style="font-weight:700;color:var(--ink);text-decoration:underline;">
              ${esc(s.name)}
            </button>
          </td>
          <td data-label="القسم">
            <span class="group-tag-pill">${esc(item.categoryName)}</span>
          </td>
          <td data-label="السعر الحالي">
            <label class="admin-price-edit"><input type="number" inputmode="decimal" min="1" step="any" value="${esc(p.price)}" data-master-price="${esc(s.id)}:${esc(p.id)}" aria-label="سعر ${esc(p.label)} في ${esc(s.name)}"><span>ج.م</span></label>
          </td>
          <td data-label="قبل الخصم">
            ${hasDiscount ? `
              <span class="plan-old-price-del">${money(p.originalPrice)} ج.م</span>
              <span class="badge-saving">وفر ${savings} (${discountPct}%)</span>
            ` : '<span class="empty-table-value" style="color:#94a3b8;">—</span>'}
          </td>
          <td data-label="المجموعة">
            <span class="group-tag-pill">${esc(p.group || 'العروض')}</span>
          </td>
          <td data-label="الحالة">
            <button type="button" class="admin-state is-${p.available ? 'on' : 'off'}" data-master-toggle="${esc(s.id)}:${esc(p.id)}" title="اضغط لتغيير التوفر">${p.available ? 'متاح' : 'غير متاح'}</button>
          </td>
          <td class="actions-cell">
            <div class="plan-actions-group">
              <button type="button" class="table-action-btn edit-btn" data-master-edit="${esc(s.id)}:${esc(p.id)}" title="تعديل العرض" aria-label="تعديل العرض">
                ${icon('edit-3')}
              </button>
              <button type="button" class="table-action-btn duplicate-btn" data-master-dup="${esc(s.id)}:${esc(p.id)}" title="تكرار العرض" aria-label="تكرار العرض">
                ${icon('copy')}
              </button>
              <button type="button" class="table-action-btn delete-btn" data-master-del="${esc(s.id)}:${esc(p.id)}" title="حذف العرض" aria-label="حذف العرض">
                ${icon('trash-2')}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    hydrateIcons(tbody);
  }

  // View Switcher Buttons (Services Grid vs Master Pricing Table)
  $('viewServicesBtn')?.addEventListener('click', () => {
    activeServicesView = 'services';
    $('viewServicesBtn')?.classList.add('active');
    $('viewAllPlansBtn')?.classList.remove('active');
    if ($('servicesGridView')) $('servicesGridView').hidden = false;
    if ($('allPlansMasterView')) $('allPlansMasterView').hidden = true;
  });

  $('viewAllPlansBtn')?.addEventListener('click', () => {
    activeServicesView = 'master-plans';
    $('viewAllPlansBtn')?.classList.add('active');
    $('viewServicesBtn')?.classList.remove('active');
    if ($('servicesGridView')) $('servicesGridView').hidden = true;
    if ($('allPlansMasterView')) $('allPlansMasterView').hidden = false;
    renderMasterPlansTable();
  });

  // Master Pricing Table Filter Listeners
  $('masterPlanSearch')?.addEventListener('input', event => {
    masterPlanSearchQuery = event.target.value;
    renderMasterPlansTable();
  });
  $('masterPlanCategoryFilter')?.addEventListener('change', event => {
    masterPlanCatFilter = event.target.value;
    renderMasterPlansTable();
  });
  $('masterPlanServiceFilter')?.addEventListener('change', event => {
    masterPlanSrvFilter = event.target.value;
    renderMasterPlansTable();
  });
  $('masterPlanStatusFilter')?.addEventListener('change', event => {
    masterPlanStatusFilter = event.target.value;
    renderMasterPlansTable();
  });

  // Prices are edited in the table itself; Enter or leaving the field saves to the draft.
  $('masterPlansTableBody')?.addEventListener('change', event => {
    const input = event.target.closest('[data-master-price]');
    if (!input || !draft || publishing) return;
    const [srvId, planId] = input.dataset.masterPrice.split(':');
    const service = draft.services.find(s => s.id === srvId), plan = service?.plans.find(p => p.id === planId);
    if (!plan) return;
    const price = Number(input.value), before = plan.price;
    if (!Number.isFinite(price) || price <= 0 || price > 1000000) {
      input.value = before;
      toast('اكتب سعر صحيح أكبر من صفر.');
      return;
    }
    if (price === before) return;
    plan.price = price;
    if (plan.originalPrice && plan.originalPrice <= price) plan.originalPrice = null;
    saveDraft();
    renderAdminTable();
    toast(`${service.name} (${plan.label}): من ${money(before)} إلى ${money(price)} ج.م. انشر التعديلات عشان يظهر للعملاء.`);
  });

  // Master Pricing Table Action Delegation
  $('masterPlansTableBody')?.addEventListener('click', async event => {
    const openSrvBtn = event.target.closest('[data-master-opensrv]');
    if (openSrvBtn) {
      openEditor(openSrvBtn.dataset.masterOpensrv);
      return;
    }

    const toggleBtn = event.target.closest('[data-master-toggle]');
    if (toggleBtn) {
      const [srvId, planId] = toggleBtn.dataset.masterToggle.split(':');
      const srv = draft.services.find(s => s.id === srvId);
      const plan = srv?.plans.find(p => p.id === planId);
      if (plan) {
        plan.available = !plan.available;
        saveDraft();
        renderMasterPlansTable();
        toast(`تم تحويل عرض "${plan.label}" إلى ${plan.available ? 'متاح' : 'غير متاح'}.`);
      }
      return;
    }

    const editBtn = event.target.closest('[data-master-edit]');
    if (editBtn) {
      const [srvId, planId] = editBtn.dataset.masterEdit.split(':');
      const srv = draft.services.find(s => s.id === srvId);
      const plan = srv?.plans.find(p => p.id === planId);
      if (plan) {
        openPlanModal(plan, { serviceId: srvId, planId });
      }
      return;
    }

    const dupBtn = event.target.closest('[data-master-dup]');
    if (dupBtn) {
      const [srvId, planId] = dupBtn.dataset.masterDup.split(':');
      const srv = draft.services.find(s => s.id === srvId);
      const plan = srv?.plans.find(p => p.id === planId);
      if (srv && plan) {
        const clone = {
          ...JSON.parse(JSON.stringify(plan)),
          id: newId('plan'),
          label: `${plan.label} (نسخة)`
        };
        srv.plans.push(clone);
        saveDraft();
        renderMasterPlansTable();
        toast(`تم تكرار عرض "${clone.label}" بنجاح.`);
      }
      return;
    }

    const delBtn = event.target.closest('[data-master-del]');
    if (delBtn) {
      const [srvId, planId] = delBtn.dataset.masterDel.split(':');
      const srv = draft.services.find(s => s.id === srvId);
      const plan = srv?.plans.find(p => p.id === planId);
      if (srv && plan) {
        if (await confirmAction('حذف العرض؟', `هل أنت متأكد من حذف عرض "${plan.label}" نهائيًا من خدمة "${srv.name}"؟`, 'حذف العرض')) {
          srv.plans = srv.plans.filter(p => p.id !== planId);
          saveDraft();
          renderMasterPlansTable();
          toast(`تم حذف عرض "${plan.label}".`);
        }
      }
      return;
    }
  });

  $('deleteServiceButton')?.addEventListener('click', async () => {
    if (!editingServiceId || publishing) return;
    if (await confirmAction('حذف الخدمة بالكامل؟', 'ستُحذف الخدمة وجميع عروضها من المسودة. يمكنك إخفاؤها بدلاً من حذفها بإلغاء «تظهر في المتجر».', 'حذف الخدمة')) {
      draft.services = draft.services.filter(s => s.id !== editingServiceId);
      editorDirty = false;
      saveDraft();
      renderAdmin();
      closeDialog('editorDialog');
      toast('تم حذف الخدمة من المسودة.');
    }
  });

  async function requestEditorClose() {
    if (editorDirty && !await confirmAction('تغييرات غير محفوظة', 'هل ترغب في إغلاق المحرر وتجاهل التعديلات الأخيرة؟', 'إغلاق وتجاهل')) {
      return;
    }
    editorDirty = false;
    closeDialog('editorDialog');
  }

  $('editorDialog')?.addEventListener('cancel', event => {
    event.preventDefault();
    requestEditorClose();
  });

  // --- Backups, Draft Previews & Publishing ---
  function downloadFile(name, text, type) {
    const blob = new Blob([text], { type: type + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  $('exportJson')?.addEventListener('click', () => {
    if (draft) {
      downloadFile(`mox-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(draft, null, 2), 'application/json');
    }
  });

  $('importJson')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !adminOpen || publishing) return;

    try {
      if (file.size > (Config.MAX_BYTES || 800000)) {
        throw new Error('حجم ملف النسخة الاحتياطية أكبر من الحد الأقصى.');
      }
      const rawObj = JSON.parse(await file.text());
      const next = CatalogParser.validate(rawObj);

      if (!await confirmAction('استيراد النسخة الاحتياطية؟', 'سيتم استبدال جميع خدمات وأقسام المسودة بهذه النسخة. لن تظهر التغييرات للزوار حتى تضغط نشر.', 'استيراد')) {
        return;
      }

      downloadFile('mox-before-import.json', JSON.stringify(draft, null, 2), 'application/json');
      draft = next;
      settingsDirty = false;
      saveDraft();
      renderAdmin();
      toast('تم استيراد النسخة بنجاح إلى المسودة.');
    } catch (error) {
      showAdminMessage('تعذّر الاستيراد: ' + error.message);
    }
  });

  $('previewDraft')?.addEventListener('click', () => {
    if (!draft || publishing) return;
    preview = true;
    renderStore();
    document.body.classList.add('draft-previewing');
    if ($('draftPreviewBar')) $('draftPreviewBar').hidden = false;
    location.hash = '#catalog';
  });

  $('returnFromPreview')?.addEventListener('click', () => {
    location.hash = '#admin';
  });

  $('discardDraft')?.addEventListener('click', async () => {
    if (!baseData || publishing) return;
    if (await confirmAction('إلغاء تغييرات المسودة؟', 'هل تريد استعادة النسخة الأساسية وإلغاء جميع التعديلات التي لم تُنشر؟', 'إلغاء التغييرات')) {
      draft = JSON.parse(JSON.stringify(baseData));
      settingsDirty = false;
      saveDraft();
      renderAdmin();
      toast('تم التراجع عن المسودة والعودة للنسخة الأساسية.');
    }
  });

  $('publishButton')?.addEventListener('click', async () => {
    if (!draft || publishing) return;

    // Check for unsaved settings first
    if (settingsDirty) {
      saveSettingsDraft(false); // Shows what is wrong when a value is not valid.
      if (settingsDirty) return;
    }

    // Check if there are actual changes
    const hasChanges = isDirty();
    if (!hasChanges) {
      showAdminMessage('لا توجد تعديلات لنشرها.');
      return;
    }

    if (!canAdmin('publish_github')) {
      showAdminMessage('النشر متاح لمالك المتجر فقط.');
      return;
    }

    const lines = draftChanges();
    if (!await confirmAction(
      'نشر التعديلات للعملاء؟',
      `${lines.slice(0, 8).map(l => '• ' + l).join('\n')}${lines.length > 8 ? `\nو${lines.length - 8} تعديلات تانية` : ''}\n\nهتظهر لكل زوار المتجر.`,
      'نشر الآن'
    )) {
      return;
    }

    publishing = true;
    const pubBtn = $('publishButton');
    const originalHTML = pubBtn ? pubBtn.innerHTML : '';

    // --- UX state: uploading ---
    if (pubBtn) {
      pubBtn.disabled = true;
      pubBtn.innerHTML = '<i data-icon="loader" class="spin"></i> <span>جاري رفع التعديلات...</span>';
      hydrateIcons(pubBtn);
    }
    updateAdminStatus();
    const locked = [...document.querySelectorAll('#adminWorkspace :is(input,textarea,select,button)')].filter(el => !el.disabled);
    locked.forEach(el => { el.disabled = true; });

    try {
      // Stamp update timestamp
      let updated = {
        ...JSON.parse(JSON.stringify(draft)),
        updatedAt: new Date().toISOString()
      };

      // Validate before publishing
      if (window.MoxCatalogParser || CatalogParser) {
        updated = (window.MoxCatalogParser || CatalogParser).validate(updated, { deferSizeCheck: true });
      }

      // --- PRE-PUBLISH: Auto-compress oversized images ---
      // GitHub API + Firestore have strict payload limits (~1MB / 1MB).
      // Base64 images can easily exceed this. We re-compress any image > 200KB.
      const IMAGE_MAX_BYTES = 200 * 1024; // 200KB per image threshold
      const TOTAL_MAX_BYTES = Config.MAX_BYTES || 800000;

      // Helper: recompress a single base64 image to target quality/dimensions
      async function recompressBase64(dataUrl, maxW, maxH, quality) {
        return new Promise(resolve => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            let w = img.naturalWidth, h = img.naturalHeight;
            if (w > maxW || h > maxH) {
              const ratio = Math.min(maxW / w, maxH / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
          };
          img.onerror = () => resolve(dataUrl); // keep original on error
          img.src = dataUrl;
        });
      }

      if (pubBtn) {
        pubBtn.innerHTML = '<i data-icon="loader" class="spin"></i> <span>جاري تحسين الصور...</span>';
        hydrateIcons(pubBtn);
      }

      // Recompress desktop images > 200KB
      for (const s of updated.services) {
        if (s.image && s.image.startsWith('data:') && s.image.length > IMAGE_MAX_BYTES) {
          try {
            s.image = await recompressBase64(s.image, 1200, 600, 0.75);
          } catch (_) {}
        }
        if (s.mobileImage && s.mobileImage.startsWith('data:') && s.mobileImage.length > IMAGE_MAX_BYTES) {
          try {
            s.mobileImage = await recompressBase64(s.mobileImage, 800, 800, 0.75);
          } catch (_) {}
        }
      }

      // Final size check after compression
      const serializer2 = window.MoxCatalogParser || CatalogParser;
      const testSerialized = JSON.stringify(updated);
      const testBytes = new TextEncoder().encode(testSerialized).length;

      if (testBytes > TOTAL_MAX_BYTES) {
        // Find the biggest offenders to tell the user
        const bigServices = updated.services
          .filter(s => (s.image?.length || 0) + (s.mobileImage?.length || 0) > 50000)
          .sort((a, b) => ((b.image?.length || 0) + (b.mobileImage?.length || 0)) - ((a.image?.length || 0) + (a.mobileImage?.length || 0)))
          .slice(0, 3)
          .map(s => `«${s.name}»`)
          .join('، ');

        throw new Error(
          `حجم ملف البيانات الإجمالي كبير جداً (${Math.round(testBytes / 1024)} كيلوبايت من أصل ${Math.floor(TOTAL_MAX_BYTES / 1024)}). ` +
          `يرجى تقليل حجم الصور المرفوعة أو عدد العروض. ` +
          (bigServices ? `الخدمات الأكبر حجماً: ${bigServices}. ` : '') +
          `نصيحة: احذف الصور الكبيرة واستبدلها بصور أصغر من قسم «صور الخدمات».`
        );
      }



      updated = serializer2.validate(updated);

      // --- 1: the permanent copy. It goes first because the server refuses it when the
      // store was updated after this page was opened, and then nothing may be published. ---
      let firestoreOK = false, conflict = false, githubError = '';
      let githubOK = false;
      try {
        const idToken = window.MoxFirebase
          ? await window.MoxFirebase.getIdToken()
          : null;

        if (idToken) {
          const serializer = window.MoxCatalogParser || CatalogParser;
          const catalogSource = serializer
            ? serializer.serialize(updated)
            : '// MOX STORE Catalog\nwindow.MOX_CATALOG = ' + JSON.stringify(updated, null, 2) + ';';

          if (pubBtn) {
            pubBtn.innerHTML = '<i data-icon="loader" class="spin"></i> <span>جاري النشر...</span>';
            hydrateIcons(pubBtn);
          }

          const publishRes = await fetch('/api/publish', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + idToken
            },
            body: JSON.stringify({
              catalogSource,
              expectedSha: sha || null,
              baseUpdatedAt: repoUpdatedAt,
              commitMessage: 'Update MOX STORE catalog — ' + new Date().toISOString()
            })
          });

          if (publishRes.ok) {
            const result = await publishRes.json();
            sha = result.sha || sha;
            githubOK = true;
          } else {
            const errData = await publishRes.json().catch(() => ({}));
            conflict = publishRes.status === 409;
            githubError = errData.error || '';
            console.warn('GitHub publish error:', errData.error || publishRes.status);
          }
        }
      } catch (ghErr) {
        console.warn('GitHub publish skipped:', ghErr);
      }

      if (conflict) throw new Error('المتجر اتحدّث من مكان تاني بعد ما فتحت الصفحة. حدّث الصفحة: تعديلاتك محفوظة وهتلاقيها، وبعدين انشر.');

      // --- 2: the live copy that visitors read straight away ---
      if (window.MoxFirebase && typeof window.MoxFirebase.publishCatalog === 'function') {
        try {
          await window.MoxFirebase.publishCatalog(updated);
          firestoreOK = true;
        } catch (fsErr) {
          console.warn('Firestore publish skipped:', fsErr);
        }
      }

      if (!firestoreOK && !githubOK) {
        throw new Error('تعذر النشر على السحابة. المسودة محفوظة ولم تُنشر؛ راجع الاتصال وإعدادات النشر ثم حاول مرة أخرى.');
      }
      // --- Update local state only after a confirmed remote write ---
      draft = JSON.parse(JSON.stringify(updated));
      baseData = JSON.parse(JSON.stringify(updated));
      live = JSON.parse(JSON.stringify(updated));
      if (githubOK) repoUpdatedAt = updated.updatedAt;

      saveDraft();
      renderStore();

      // --- UX state: success ---
      if (pubBtn) {
        pubBtn.innerHTML = '<i data-icon="check-circle"></i> <span>تم النشر بنجاح</span>';
        pubBtn.classList.add('button-success');
        hydrateIcons(pubBtn);
        setTimeout(() => {
          pubBtn.innerHTML = originalHTML;
          pubBtn.classList.remove('button-success');
          hydrateIcons(pubBtn);
        }, 3000);
      }

      showAdminMessage(firestoreOK && githubOK ? 'التعديلات اتنشرت وظهرت للعملاء.'
        : firestoreOK ? `التعديلات ظهرت للعملاء، لكن النسخة الدائمة ما اتحفظتش${githubError ? ` (${githubError})` : ''}. نزّل نسخة احتياطية وبلّغنا.`
        : 'التعديلات اتحفظت وهتظهر للعملاء خلال دقايق.');
      toast('تم نشر التعديلات.');

    } catch (error) {
      // --- UX state: error ---
      showAdminMessage('خطأ في النشر: ' + error.message);
      if (pubBtn) {
        pubBtn.innerHTML = '<i data-icon="alert-triangle"></i> <span>فشل النشر — حاول مجدداً</span>';
        pubBtn.classList.add('button-danger');
        hydrateIcons(pubBtn);
        setTimeout(() => {
          pubBtn.innerHTML = originalHTML;
          pubBtn.classList.remove('button-danger');
          hydrateIcons(pubBtn);
        }, 4000);
      }
    } finally {
      publishing = false;
      locked.forEach(el => { el.disabled = false; });
      renderAdmin();
    }
  });

  $('logoutButton')?.addEventListener('click', async () => {
    if (publishing) return;
    if ((isDirty() || settingsDirty) && !await confirmAction('تسجيل الخروج؟', 'فيه تعديلات لسه ما اتنشرتش. هتفضل محفوظة على الجهاز ده.', 'تسجيل خروج')) {
      return;
    }
    if (settingsDirty) saveSettingsDraft(true);
    saveDraft();
    settingsDirty = false;
    adminOpen = false;
    window.MoxAdminAuth.logout(false);
  });

  // Safe window unloads
  window.addEventListener('beforeunload', event => {
    if (editorDirty || settingsDirty || categoryDirty || paymentDirty || publishing) {
      event.preventDefault();
      event.returnValue = '';
    }
  });


  // Keyboard accessibility for interactive service cards
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      const card = event.target.closest('[data-open-service]');
      if (card && !card.matches('button, a') && (event.target === card || !event.target.closest('button, a, input, select, textarea'))) {
        event.preventDefault();
        openService(card.dataset.openService, card.dataset.plan);
      }
    }
  });

  // Global Click Delegations
  document.addEventListener('click', event => {
    const openBtn = event.target.closest('[data-open-service]');
    if (openBtn) {
      openService(openBtn.dataset.openService, openBtn.dataset.plan);
      return;
    }

    const closeBtn = event.target.closest('[data-close-dialog]');
    if (closeBtn) {
      const dialogId = closeBtn.dataset.closeDialog;
      if (dialogId === 'editorDialog') {
        requestEditorClose();
      } else if (dialogId === 'categoryDialog') {
        requestCategoryClose();
      } else if (dialogId === 'paymentDialog') {
        requestPaymentClose();
      } else {
        closeDialog(dialogId);
      }
      return;
    }

    if (event.target.closest('.contact-trigger')) {
      contact();
      return;
    }

    if (event.target.closest('[data-action="focus-search"]')) {
      location.hash = '#catalog';
      setTimeout(() => $('searchInput')?.focus(), 80);
    }
  });

  // Expose safe read-only MCP discovery tools if supported by host
  if (document.modelContext?.registerTool) {
    const lifetime = new AbortController();
    const register = tool => {
      try {
        Promise.resolve(document.modelContext.registerTool(tool, { signal: lifetime.signal })).catch(() => {});
      } catch (_) {}
    };

    register({
      name: 'search_mox_services',
      title: 'البحث في خدمات MOX',
      description: 'البحث في كتالوج خدمات MOX المتاحة وأسعارها.',
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string', maxLength: 200 } },
        additionalProperties: false
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute(input) {
        return SearchEngine.filter(viewData(), { query: input?.query || '' }).map(s => ({
          id: s.id,
          name: s.name,
          category: s.category,
          minPrice: SearchEngine.minPrice(s),
          plans: (s.plans || []).filter(p => p.available)
        }));
      }
    });

    window.addEventListener('pagehide', () => lifetime.abort(), { once: true });
  }

  // --- Optional Storefront Google Authentication & Role-Based UI Controller ---
  function setupStorefrontAuth() {
    const loginBtn = $('headerGoogleLoginBtn');
    const userPill = $('headerUserPill');
    const userAvatar = $('headerUserAvatar');
    const userName = $('headerUserName');
    const adminBtn = $('headerAdminBtn');
    const navAdminLink = $('navAdminLink');
    const signOutBtn = $('headerSignOutBtn');

    function checkActiveAdminSession() {
      const authorized = isAuthorizedAdmin();
      if (authorized) {
        if (adminBtn) adminBtn.hidden = false;
        if (navAdminLink) navAdminLink.hidden = false;
        return true;
      }
      if (adminBtn) adminBtn.hidden = true;
      if (navAdminLink) navAdminLink.hidden = true;
      return false;
    }

    async function applyAuthState(user) {
      if (!user) {
        verifiedAdminEmail = '';
        if (loginBtn) {
          loginBtn.hidden = false;
          loginBtn.disabled = false;
        }
        if (userPill) userPill.hidden = true;
        if (!isAuthorizedAdmin()) {
          if (adminBtn) adminBtn.hidden = true;
          if (navAdminLink) navAdminLink.hidden = true;
        }
        return;
      }

      if (loginBtn) loginBtn.hidden = true;
      if (userPill) {
        userPill.hidden = false;
        if (userName) userName.textContent = user.displayName || user.email.split('@')[0];
        if (userAvatar) {
          if (user.photoURL) {
            userAvatar.src = user.photoURL;
            userAvatar.hidden = false;
          } else {
            userAvatar.hidden = true;
          }
        }
      }

      let isAdmin = false;
      let role = null;
      try {
        if (window.MoxFirebase && typeof window.MoxFirebase.checkAdminAuthorization === 'function') {
          const authCheck = await window.MoxFirebase.checkAdminAuthorization(user.email);
          if (authCheck && authCheck.authorized) {
            isAdmin = true;
            role = String(authCheck.role || 'OWNER').toUpperCase();
          }
        }
      } catch (err) {
        console.warn('Failed checking admin role:', err);
      }

      verifiedAdminEmail = isAdmin ? String(user.email).toLowerCase().trim() : '';
      if (isAdmin) {
        if (adminBtn) adminBtn.hidden = false;
        if (navAdminLink) navAdminLink.hidden = false;

        const timeoutMs = (Config?.SESSION_TIMEOUT_MINUTES || 60) * 60 * 1000;
        const sessionPayload = {
          role,
          repo: '',
          branch: 'main',
          token: '',
          email: user.email,
          name: user.displayName || user.email,
          photo: user.photoURL || '',
          loginMethod: 'google',
          authTime: Date.now(),
          expiresAt: Date.now() + timeoutMs
        };
        try {
          sessionStorage.setItem('mox_admin_session_v3', JSON.stringify(sessionPayload));
          localStorage.setItem('mox_admin_session_v3', JSON.stringify(sessionPayload));
        } catch (_) {}

        if (window.MoxAdminAuth && typeof window.MoxAdminAuth.setSession === 'function') {
          window.MoxAdminAuth.setSession(role, sessionPayload, true);
        }

        // Preload admin script in background so clicking is instantaneous!
        loadAdminScript().catch(() => {});

        // If user is currently on #admin or enters admin view, open workspace immediately!
        if (location.hash === '#admin' || location.hash.startsWith('#admin/')) {
          if (window.MoxAdmin && typeof window.MoxAdmin.init === 'function') {
            window.MoxAdmin.init();
          } else {
            loadAdminScript().then(a => a?.init?.());
          }
        }
      } else {
        // Customer account logged in: strictly hide admin buttons, remove sessions, kick off #admin
        if (adminBtn) adminBtn.hidden = true;
        if (navAdminLink) navAdminLink.hidden = true;
        try {
          sessionStorage.removeItem('mox_admin_session_v3');
          localStorage.removeItem('mox_admin_session_v3');
        } catch (_) {}
        if (location.hash === '#admin' || location.hash.startsWith('#admin/')) {
          location.hash = '#catalog';
          route();
        }
      }
    }

    const handleAdminClick = (e) => {
      e.preventDefault();
      if (!isAuthorizedAdmin()) {
        toast('عفواً، لوحة التحكم مخصصة للمدير فقط بعد تسجيل الدخول بحسابه في الموقع.');
        return;
      }
      if (location.hash === '#admin') {
        route();
      } else {
        location.hash = '#admin';
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    };

    // Bind all buttons & links pointing to admin (header, nav)
    document.querySelectorAll('a[href="#admin"], [data-open-admin], #headerAdminBtn, #navAdminLink').forEach(btn => {
      btn.addEventListener('click', handleAdminClick);
    });

    // Global keyboard shortcut: Ctrl+Shift+A or Alt+A
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) || (e.altKey && (e.key === 'A' || e.key === 'a'))) {
        e.preventDefault();
        if (!isAuthorizedAdmin()) {
          toast('عفواً، لوحة التحكم مخصصة للمدير فقط بعد تسجيل الدخول بحسابه في الموقع.');
          return;
        }
        location.hash = '#admin';
        route();
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    });

    // Check initial session state to reveal admin button immediately if already authenticated
    checkActiveAdminSession();

    if (loginBtn) {
      loginBtn.addEventListener('click', async () => {
        if (!window.MoxFirebase || typeof window.MoxFirebase.signInWithGoogle !== 'function') {
          toast('خدمة تسجيل الدخول غير متوفرة حالياً.');
          return;
        }
        try {
          loginBtn.disabled = true;
          const user = await window.MoxFirebase.signInWithGoogle();
          if (user) {
            await applyAuthState(user);
            const check = await window.MoxFirebase.checkAdminAuthorization(user.email);
            if (check?.authorized) {
              toast(`مرحبًا بك يا أدمن (${user.displayName || user.email})! تم إظهار زر لوحة التحكم.`);
            } else {
              toast(`أهلاً بك يا ${user.displayName || 'عميلنا العزيز'}! يمكنك متابعة التسوق بكل حرية.`);
            }
          }
        } catch (err) {
          console.warn('Google sign-in error:', err);
          toast(err.message || 'تعذّر تسجيل الدخول بحساب Google.');
        } finally {
          if (loginBtn) loginBtn.disabled = false;
        }
      });
    }

    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        try {
          if (window.MoxFirebase && typeof window.MoxFirebase.signOut === 'function') {
            await window.MoxFirebase.signOut();
          }
          try {
            sessionStorage.removeItem('mox_admin_session_v3');
            localStorage.removeItem('mox_admin_session_v3');
          } catch (_) {}
          if (adminBtn) adminBtn.hidden = true;
          if (navAdminLink) navAdminLink.hidden = true;
          await applyAuthState(null);
          toast('تم تسجيل الخروج بنجاح.');
          if (location.hash === '#admin') {
            location.hash = '#catalog';
          }
        } catch (err) {
          console.warn('Sign-out error:', err);
        }
      });
    }

    // Subscribe to Firebase Auth state updates
    (async () => {
      try {
        if (window.MoxFirebase && typeof window.MoxFirebase.onAuthStateChanged === 'function') {
          await window.MoxFirebase.onAuthStateChanged(async (user) => {
            await applyAuthState(user);
          });
        }
      } catch (err) {
        console.warn('Auth observer setup failed:', err);
      }
    })();
  }

  // --- Initialization ---
  hydrateIcons();
  renderStore();
  route();
  updateOrdersBadgeCount();
  setupStorefrontAuth();

  // --- Live Catalog Hydration from Firestore ---
  // After initial render from static bundle, check Firestore for newer published catalog.
  // This ensures visitors see admin changes instantly without waiting for Vercel redeployment.
  const liveCatalogReady = (async () => {
    try {
      if (window.MoxFirebase && typeof window.MoxFirebase.fetchLiveCatalog === 'function') {
        const liveCatalog = await window.MoxFirebase.fetchLiveCatalog();
        if (liveCatalog && liveCatalog.updatedAt) {
          const staticUpdatedAt = live?.updatedAt || '';
          if (liveCatalog.updatedAt > staticUpdatedAt) {
            try {
              const validated = CatalogParser.validate(liveCatalog);
              live = validated;
              if (adminOpen && draft && !publishing) await startWorkspace(live, sha);
              renderStore();
              if ($('serviceDialog').open) ensureServiceCurrent();
              if (!$('cartDrawer').hidden) { renderCart(); setCheckoutStep(1); toast('اتحدثت بيانات الكتالوج؛ راجع السلة قبل الإرسال.'); }
              console.log('Storefront hydrated with live Firestore catalog.');
            } catch (parseErr) {
              console.warn('Live catalog from Firestore failed validation:', parseErr);
            }
          }
        }
      }
    } catch (err) {
      console.warn('Live catalog hydration skipped:', err);
    }
  })();
})();

