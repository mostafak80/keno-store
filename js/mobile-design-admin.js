/**
 * MOX STORE — Mobile Design Admin Panel
 * All settings stored under 'mobileDesign' key and applied via
 * CSS custom properties ONLY inside @media (max-width: 780px).
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'mox_mobile_design_v1';

  const DEFAULTS = {
    layout: 'grid', columns: 3,
    cardScale: 5, gap: 12,
    showDesc: true, showCategory: true, showArtwork: true,
    showPrice: true, showOrderBtn: true,
    accentColor: '#ff3d41', bgColor: '#131111',
    cardBgColor: '#1e1b1b', inkColor: '#f7f6f2',
    navBgColor: '#0f0d0d', headerBgColor: '#131111',
    fontScale: 100, cardRadius: 16, fontFamily: 'cairo',
    showSearch: true, showCategoryFilter: true, animationsEnabled: true,
    showJourneySteps: true, collapseNotes: true, showPlanArt: true,
    imageFit: 'cover', showWordmark: true,
  };

  let current = { ...DEFAULTS };

  function loadLocal() {
    try { const r = localStorage.getItem(STORAGE_KEY); return r ? JSON.parse(r) : null; } catch (_) { return null; }
  }
  function saveLocal(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (_) {}
  }
  async function saveToFirestore(s) {
    if (!root.MoxFirebase) return false;
    try { return await root.MoxFirebase.saveDesignSettings(s, 'mobile') === true; }
    catch (_) { return false; }
  }
  async function loadFromFirestore() {
    if (!root.MoxFirebase) return null;
    try { return await root.MoxFirebase.loadDesignSettings('mobile'); }
    catch (_) { return null; }
  }

  function applySettings(s) {
    current = Object.assign({}, DEFAULTS, s);
    var r = document.documentElement, body = document.body;
    r.style.setProperty('--kd-m-accent',     current.accentColor);
    r.style.setProperty('--kd-m-bg',         current.bgColor);
    r.style.setProperty('--kd-m-card-bg',    current.cardBgColor);
    r.style.setProperty('--kd-m-ink',        current.inkColor);
    r.style.setProperty('--kd-m-nav-bg',     current.navBgColor);
    r.style.setProperty('--kd-m-header-bg',  current.headerBgColor);
    var cols = current.layout === 'vertical' ? 1 : Math.max(1, Math.min(3, current.columns));
    r.style.setProperty('--kd-m-cols', String(cols));
    r.style.setProperty('--kd-m-gap',  current.gap + 'px');
    var scaleNum = Math.max(1, Math.min(10, current.cardScale));
    var sf = (0.60 + ((scaleNum - 1) / 9) * 0.80).toFixed(3);
    r.style.setProperty('--kd-m-scale', sf);
    r.style.setProperty('--kd-m-font-scale', (current.fontScale / 100).toFixed(2));
    r.style.setProperty('--kd-m-radius', current.cardRadius + 'px');
    body.classList.toggle('kd-m-vertical', current.layout === 'vertical' || cols === 1);
    [1,2,3].forEach(function(i){ body.classList.remove('kd-m-cols-'+i); });
    body.classList.add('kd-m-cols-' + cols);
    body.classList.toggle('kd-m-hide-desc',      !current.showDesc);
    body.classList.toggle('kd-m-hide-cat',       !current.showCategory);
    body.classList.toggle('kd-m-hide-artwork',   !current.showArtwork);
    body.classList.toggle('kd-m-hide-price',     !current.showPrice);
    body.classList.toggle('kd-m-hide-order-btn', !current.showOrderBtn);
    body.classList.toggle('kd-m-no-search',      !current.showSearch);
    body.classList.toggle('kd-m-no-cat-filter',  !current.showCategoryFilter);
    body.classList.toggle('kd-m-no-animations',  !current.animationsEnabled);
    body.classList.toggle('kd-m-hide-journey',   !current.showJourneySteps);
    body.classList.toggle('kd-m-no-collapse-notes',!current.collapseNotes);
    body.classList.toggle('kd-m-hide-plan-art',  !current.showPlanArt);
    r.style.setProperty('--kd-m-image-fit', current.imageFit || 'cover');
    body.classList.toggle('kd-m-hide-wordmark', !current.showWordmark);
  }

  // Admin controls: only what changes the current phone design.
  var CHECKS = [['mdShowArtwork','showArtwork'],['mdShowPrice','showPrice'],['mdShowPlanArt','showPlanArt'],['mdShowSearch','showSearch'],['mdShowCategoryFilter','showCategoryFilter'],['mdAnimationsEnabled','animationsEnabled']];
  function byId(id){ return document.getElementById(id); }

  function syncForm() {
    byId('mdFontScale').value = current.fontScale;
    byId('mdFontScaleLabel').textContent = current.fontScale;
    byId('mdImageFit').value = current.imageFit || 'cover';
    CHECKS.forEach(function(p){ byId(p[0]).checked = current[p[1]] !== false; });
  }

  function liveApply(partial) {
    applySettings(Object.assign({}, current, partial));
  }

  async function publish(){
    var msg = byId('mobileDesignSaveMsg'), btn = byId('mobileDesignSaveBtn');
    btn.disabled = true; msg.hidden = false; msg.classList.remove('is-error'); msg.textContent = 'جاري الحفظ…';
    saveLocal(current);
    var ok = await saveToFirestore(current);
    msg.textContent = ok ? 'شكل الموبايل اتنشر وظهر للعملاء.' : 'التصميم اتحفظ على جهازك بس. راجع الإنترنت وحاول تاني.';
    msg.classList.toggle('is-error', !ok);
    btn.disabled = false;
  }

  function wireControls() {
    byId('mdFontScale').addEventListener('input', function(e){ byId('mdFontScaleLabel').textContent = e.target.value; liveApply({ fontScale: Number(e.target.value) }); });
    byId('mdImageFit').addEventListener('change', function(e){ liveApply({ imageFit: e.target.value }); });
    CHECKS.forEach(function(p){ byId(p[0]).addEventListener('change', function(e){ liveApply({ [p[1]]: e.target.checked }); }); });
    byId('mobileDesignSaveBtn').addEventListener('click', publish);
    byId('mobileDesignResetBtn').addEventListener('click', async function(){
      if (!await root.confirmAdminAction('ترجّع شكل الموبايل الأصلي؟', 'إعدادات الموبايل هترجع زي ما كانت، وهتتنشر للعملاء على طول.', 'رجّع الأصلي')) return;
      applySettings(DEFAULTS); syncForm(); await publish();
    });
    byId('mobilePreviewToggleBtn').addEventListener('click', function(){
      saveLocal(current); // The preview window reads the settings saved on this device.
      window.open(location.href.split('#')[0], 'mox_mobile_preview', 'width=420,height=820,scrollbars=yes,resizable=yes');
    });
  }

  function injectMobileCss(){
    if(document.getElementById('kd-mobile-design-style')) return;
    var s = document.createElement('style');
    s.id = 'kd-mobile-design-style';
    s.textContent = '@media (max-width: 780px) {\n  :root { --accent: var(--kd-m-accent, #ff3d41); --bg: var(--kd-m-bg, #131111); --paper: var(--kd-m-card-bg, #1e1b1b); --ink: var(--kd-m-ink, #f7f6f2); }\n  body { background: var(--kd-m-bg, #131111); }\n  .site-header, header { background: var(--kd-m-header-bg, #131111) !important; }\n  .mobile-bottom-nav { background: var(--kd-m-nav-bg, #0f0d0d) !important; }\n  .service-grid { grid-template-columns: repeat(var(--kd-m-cols, 3), minmax(0, 1fr)) !important; gap: var(--kd-m-gap, 12px) !important; }\n  body.kd-m-vertical .service-grid { grid-template-columns: 1fr !important; }\n  .service-card { border-radius: var(--kd-m-radius, 16px) !important; background: var(--kd-m-card-bg, #1e1b1b) !important; }\n  body { font-size: calc(1rem * var(--kd-m-font-scale, 1)) !important; }\n  body.kd-m-hide-desc .card-description { display: none !important; }\n  body.kd-m-hide-cat .card-category-tag, body.kd-m-hide-cat .plans-count-tag { display: none !important; }\n  body.kd-m-hide-artwork .mobile-service-art { display: none !important; }\n  body.kd-m-hide-price .card-price { display: none !important; }\n  body.kd-m-hide-order-btn .service-card .button { display: none !important; }\n  body.kd-m-no-search #discoverySearch { display: none !important; }\n  body.kd-m-no-cat-filter #mobileCategoryFilter { display: none !important; }\n  body.kd-m-no-animations * { transition: none !important; animation: none !important; }\n  body.kd-m-hide-journey .service-journey-steps { display: none !important; }\n  body.kd-m-hide-plan-art .plan-art { display: none !important; }\n}\nbody.kd-preview-mobile .service-grid { grid-template-columns: repeat(var(--kd-m-cols, 3), minmax(0, 1fr)) !important; max-width: 390px !important; margin: 0 auto !important; }\n';
    document.head.appendChild(s);
  }

  async function init(){
    injectMobileCss();
    var local = loadLocal();
    applySettings(local || DEFAULTS);
    if (root.name === 'mox_mobile_preview' && local) return; // The admin's preview window shows the unpublished settings.
    try { var remote = await loadFromFirestore(); if(remote){ applySettings(remote); saveLocal(remote); } } catch(_){}
  }

  root.initMobileDesignPanel = function(){
    var card = byId('mobileDesignCard');
    if(!card) return;
    syncForm();
    if(card.dataset.ready) return;
    card.dataset.ready = '1';
    wireControls();
  };

  root.MoxMobileDesign = { init: init, applySettings: applySettings, current: function(){ return Object.assign({}, current); } };

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})(typeof window !== 'undefined' ? window : this);
