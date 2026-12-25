/** MOX STOREfront composition and motion. No pricing, payment or admin state is stored here.
 * render() always receives the active validated catalog, including admin preview/live updates.
 * Exported selectors are pure and can be tested with node --test tests/storefront.test.cjs.
 */
(function (root) {
  'use strict';
  const isOrderable = service => service.visible === true && service.available !== false && service.status !== 'unavailable';
  const lowestPlan = service => (service.plans || []).filter(p => p.available === true && Number.isFinite(p.price) && p.price > 0)
    .reduce((best, plan) => !best || plan.price < best.price ? plan : best, null);
  function selectPicks(data, limit = 4) {
    const eligible = (data.services || []).filter(isOrderable).filter(s => lowestPlan(s));
    const ordered = [...eligible.filter(s => s.featured), ...eligible.filter(s => !s.featured)];
    const chosen = [];
    // Show different needs first, then fill with other real available services.
    for (const category of ['games', 'entertainment', 'ai', 'apps']) {
      const service = ordered.find(s => s.category === category);
      if (service && chosen.length < limit) chosen.push(service);
    }
    for (const service of ordered) if (chosen.length < limit && !chosen.includes(service)) chosen.push(service);
    return chosen.map(service => ({ service, plan: lowestPlan(service) }));
  }
  function collections(data) {
    return (data.categories || []).filter(category => category.id !== 'custom').map(category => ({ ...category,
      count: (data.services || []).filter(s => s.visible && s.category === category.id).length
    })).filter(c => c.count > 0);
  }
  const api = { isOrderable, lowestPlan, selectPicks, collections };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let data = null;
  let presentation = null;
  let lastSuggestion = '';
  let resultsScrollFrame = null;
  function scrollToServices() {
    // Wait for the filtered cards and heading to finish rendering before measuring.
    if (resultsScrollFrame !== null) cancelAnimationFrame(resultsScrollFrame);
    resultsScrollFrame = requestAnimationFrame(() => {
      resultsScrollFrame = null;
      // Sticky chips stay above the results; on short screens they scroll away, so land on them instead.
      const tabs = $('categoryTabs'), sticky = tabs?.getClientRects().length && getComputedStyle(tabs).position === 'sticky';
      const results = $('serviceGrid')?.classList.contains('mx-shelves') ? $('serviceGrid') : $('resultsTitle')?.closest('.results-meta');
      const target = tabs?.getClientRects().length && !sticky ? tabs : results;
      const chips = sticky ? tabs.getBoundingClientRect().height : 0;
      if (!target || !target.getClientRects().length) return;
      const header = document.querySelector('.site-header');
      const headerStyle = header && getComputedStyle(header);
      const stickyHeight = headerStyle && ['sticky', 'fixed'].includes(headerStyle.position)
        ? header.getBoundingClientRect().height + Math.max(0, parseFloat(headerStyle.top) || 0) : 0;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - stickyHeight - chips - 6);
      const noMotion = reduced.matches || document.body.classList.contains('kd-no-animations') ||
        document.body.classList.contains('kd-m-no-animations');
      if (noMotion) {
        window.scrollTo({ top, behavior: 'instant' });
      } else {
        // Commit cancellation before starting another animation to the same destination.
        window.scrollTo({ top: window.scrollY, behavior: 'instant' });
        resultsScrollFrame = requestAnimationFrame(() => {
          resultsScrollFrame = null;
          window.scrollTo({ top, behavior: 'smooth' });
        });
      }
    });
  }
  function discoveryCandidates() {
    const ids = new Set([...document.querySelectorAll('#serviceGrid .service-card[data-open-service]')].map(el => el.dataset.openService));
    return (data?.services || []).filter(s => ids.has(s.id) && isOrderable(s) && lowestPlan(s));
  }
  function resetDiscovery() {
    $('discoverySuggestion')?.replaceChildren();
  }
  function suggestService() {
    if (!presentation) return;
    let candidates = discoveryCandidates();
    if (candidates.length > 1) candidates = candidates.filter(s => s.id !== lastSuggestion);
    if (!candidates.length) return;
    const service = candidates[Math.floor(Math.random() * candidates.length)];
    const plan = lowestPlan(service);
    const {esc,money} = presentation;
    lastSuggestion = service.id;
    const image = service.mobileImage || service.image || root.MoxServiceArt?.mobile(service.id);
    $('discoverySuggestion').innerHTML = `<article class="discovery-result">
      ${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}
      <div class="discovery-result-copy"><strong dir="auto">${esc(service.name)}</strong><p>${esc(plan.label)}</p><span class="discovery-result-price">${money(plan.price)} جنيه</span></div>
      <div class="discovery-result-actions"><button type="button" class="button button-red" data-open-service="${esc(service.id)}" data-plan="${esc(plan.id)}">شوف العرض</button><button type="button" class="button button-outline" data-dismiss-discovery>إغلاق الاقتراح</button></div>
    </article>`;
  }
  let observer = null;
  const observed = new WeakSet();
  function updateMotion() {
    document.body.classList.toggle('motion-paused', reduced.matches);
    document.documentElement.classList.toggle('motion-paused', reduced.matches);
  }
  function refresh() {
    if ($('discoverService')) {
      const available = discoveryCandidates().length > 0;
      $('discoverService').disabled = !available;
      $('discoverService').title = available ? 'اكتشف عرضًا من النتائج الحالية' : 'لا توجد عروض متاحة في النتائج الحالية؛ جرّب قسمًا آخر';
    }
    if (!observer && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          if (!reduced.matches) entry.target.classList.add('motion-arrive');
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.08 });
    }
    if (observer) document.querySelectorAll('#storefront .collection-tile, #storefront .pick-card, #serviceGrid .service-card, #storefront .payment-tile, #storefront .steps-grid article').forEach(el => {
      if (!observed.has(el)) { observed.add(el); observer.observe(el); }
    });
  }
  function render(catalog, utils) {
    data = catalog;
    presentation = utils;
    resetDiscovery();
    const { esc, icon, money } = utils;
    if ($('collectionGrid')) $('collectionGrid').innerHTML = collections(data).map(c => `
      <button type="button" class="collection-tile" data-collection="${esc(c.id)}" aria-pressed="false">
        <span class="collection-symbol">${icon(c.icon)}</span><b>${esc(c.name)}</b><small>${c.count} خدمة</small>
      </button>`).join('');
    const picks = selectPicks(data);
    if ($('picks')) $('picks').hidden = picks.length === 0;
    if ($('picksGrid')) $('picksGrid').innerHTML = picks.map(({service: s, plan: p}) => {
      const category = data.categories.find(c => c.id === s.category);
      const imgSrc = s.mobileImage || s.image || root.MoxServiceArt?.mobile(s.id) || '';
      const image = imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" decoding="async">` : '';
      return `<button type="button" class="pick-card" data-open-service="${esc(s.id)}" data-plan="${esc(p.id)}" aria-label="${esc(`${s.name}، ${p.label}، ${money(p.price)} جنيه`)}">
        <span class="pick-art">${image || `<strong dir="auto">${esc(s.mark || s.name)}</strong>${icon(s.icon)}`}</span>
        <span class="pick-content"><small>${esc(category?.name || '')}</small><b>${(window.MoxServiceNameHtml||esc)(s.name)}</b><span class="pick-plan">${esc(p.label)}</span>
        <span class="pick-bottom"><span class="pick-price"><bdi>${money(p.price)}</bdi> <small>جنيه</small></span><span class="pick-arrow" aria-hidden="true">${icon('arrow-left')}</span></span></span>
      </button>`;
    }).join('');
    $('picksGrid')?.querySelectorAll('img').forEach(img => img.addEventListener('error', () => {
      const card = img.closest('[data-open-service]');
      const service = data.services.find(s => s.id === card.dataset.openService);
      if (service) img.parentElement.innerHTML = `<strong dir="auto">${esc(service.mark || service.name)}</strong>${icon(service.icon)}`;
    }, { once: true }));
    if ($('stageMiniOffers')) $('stageMiniOffers').innerHTML = picks.filter(p => ['ai','entertainment'].includes(p.service.category)).slice(0,2).map(({service: s, plan: p}) => `
      <button type="button" class="mini-offer" data-open-service="${esc(s.id)}" data-plan="${esc(p.id)}">
        ${icon(s.icon)}<span><b>${esc(s.name)}</b><small>${esc(p.label)} · <bdi>${money(p.price)}</bdi> جنيه</small></span>
      </button>`).join('');
    const methods = (data.paymentMethods || []).filter(m => m.enabled);
    if ($('payments')) $('payments').hidden = methods.length === 0;
    if ($('paymentShowcaseGrid')) $('paymentShowcaseGrid').innerHTML = methods.map(m => `
      <article class="payment-tile"><span class="payment-symbol">${icon(m.icon || 'wallet-cards')}</span>
        <h3 dir="auto">${esc(m.name)}</h3><bdi dir="ltr">${esc(m.number || m.accountName || '')}</bdi>
        ${m.accountName ? `<small dir="auto">${esc(m.accountName)}</small>` : ''}
        ${m.number ? `<button type="button" data-copy-method="${esc(m.id)}" aria-label="${esc('نسخ بيانات ' + m.name)}">${icon('copy')} نسخ البيانات</button>` : ''}
      </article>`).join('');
    // FAQ follows enabled payment methods, including later admin changes.
    const faqPhone = $('faqPayment');
    if (faqPhone) {
      const paragraph = faqPhone.closest('p');
      const lead = document.createTextNode(methods.length ? `طرق الدفع المتاحة: ${methods.map(m => m.name).join('، ')}. بيانات التحويل موضحة في قسم طرق الدفع وعند اختيار العرض. أكّد السعر والإتاحة على واتساب قبل التحويل.` : 'تواصل مع MOX لتأكيد وسيلة الدفع المتاحة قبل التحويل.');
      const anchor = document.createElement('bdi'); anchor.id = 'faqPayment'; anchor.hidden = true;
      paragraph.replaceChildren(lead, anchor);
    }
    refresh();
  }
  function discover(query, collection) {
    const input = $('searchInput');
    if (!input) return;
    const tab = [...($('categoryTabs')?.querySelectorAll('[data-category]') || [])].find(el => el.dataset.category === (collection || 'all'));
    // Clear a previous query before changing category so a category never looks empty accidentally.
    input.value = query || '';
    if ($('discoverySearch')) $('discoverySearch').value = input.value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    tab?.click();
    location.hash = '#catalog';
    scrollToServices();
    input.focus({ preventScroll: true });
    document.querySelectorAll('[data-collection]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.collection === collection)));
  }
  /** The category chips stick right under the header, whatever its height is. */
  function trackHeader() {
    const header = document.querySelector('.site-header');
    if (!header) return;
    const update = () => document.documentElement.style.setProperty('--mx-header-h', `${Math.round(header.getBoundingClientRect().height)}px`);
    update();
    if ('ResizeObserver' in window) new ResizeObserver(update).observe(header);
  }
  document.addEventListener('DOMContentLoaded', () => {
    updateMotion();
    trackHeader();
    document.addEventListener('click', event => {
      if (event.target.closest('[data-jump-categories]')) scrollToServices();
    });
    reduced.addEventListener?.('change', updateMotion);
    $('discoverySearchForm')?.addEventListener('submit', event => {
      event.preventDefault();
      discover($('discoverySearch').value.trim());
    });
    $('categoryTabs')?.addEventListener('click', event => {
      const tab = event.target.closest('[data-category]');
      if (tab) {
        document.querySelectorAll('[data-collection]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.collection === tab.dataset.category)));
        resetDiscovery();
        if (!reduced.matches && !document.body.classList.contains('kd-no-animations')) {
          tab.classList.remove('category-pop');
          void tab.offsetWidth;
          tab.classList.add('category-pop');
        }
      }
    });
    $('categoryTabs')?.addEventListener('pointermove', event => {
      if (reduced.matches || event.pointerType !== 'mouse' || document.body.classList.contains('kd-no-animations')) return;
      const tab = event.target.closest('[data-category]');
      if (!tab) return;
      const rect = tab.getBoundingClientRect();
      tab.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
      tab.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
    });
    $('discoverService')?.addEventListener('click', suggestService);
    $('discoverySuggestion')?.addEventListener('click', event => {
      if (event.target.closest('[data-dismiss-discovery]')) {
        resetDiscovery();
        $('discoverService')?.focus({preventScroll:true});
      }
    });
    $('searchInput')?.addEventListener('input', resetDiscovery);
    document.addEventListener('click', async event => {
      const tile = event.target.closest('[data-collection]');
      if (tile) discover('', tile.dataset.collection);
      const quick = event.target.closest('[data-discover-query]');
      if (quick) discover(quick.dataset.discoverQuery);
      const button = event.target.closest('[data-copy-method]');
      if (button && data) {
        const method = data.paymentMethods.find(m => m.enabled && m.id === button.dataset.copyMethod);
        if (!method?.number) return;
        const success = await root.MoxOrder?.copyToClipboard(method.number);
        const status = $('paymentCopyStatus');
        if (status) status.textContent = success ? `تم نسخ بيانات ${method.name}. تأكد من اسم المستلم قبل التحويل.` : `تعذّر النسخ التلقائي. انسخ البيانات يدويًا: ${method.number}`;
        button.focus({ preventScroll: true });
      }
    });
    // Stop continuous artwork animation when the tab is not visible.
    document.addEventListener('visibilitychange', () => document.body.classList.toggle('motion-background', document.hidden));
    refresh();
  });
  root.MoxStorefront = { ...api, render, refresh, scrollToServices };
})(typeof window !== 'undefined' ? window : globalThis);
