/**
 * MOX STORE — ad and visitor measurement.
 * Loads Meta Pixel and/or Google Analytics 4 only when the owner saved their ids in the admin
 * settings (validated by catalog-parser). Nothing is loaded and nothing is sent without an id,
 * and admin pages are never measured.
 *
 * Events (Meta / GA4):
 *  PageView / page_view            every page load
 *  ViewContent / view_item          a service opens (content_name = service name)
 *  Contact / generate_lead          any WhatsApp button or link
 *  InitiateCheckout / begin_checkout the customer moves past choosing an offer
 *  Purchase / purchase              a MOX- order is created and sent on WhatsApp (value in EGP)
 */
(function (root) {
  'use strict';
  const state = { pixel: '', ga: '', started: false, checkoutSeen: new Set() };
  const isAdmin = () => /^#admin(\/|$)/.test(root.location.hash) || Boolean(document.getElementById('adminView') && !document.getElementById('adminView').hidden);
  const plainName = name => String(name || '').split(/\s+—\s+/)[0].slice(0, 100);

  function loadScript(src) {
    const s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  }

  function startPixel(id) {
    if (root.fbq) return;
    const fbq = function () { fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments); };
    fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = [];
    root.fbq = fbq; if (!root._fbq) root._fbq = fbq;
    loadScript('https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', id);
    fbq('track', 'PageView');
  }

  function startGa(id) {
    root.dataLayer = root.dataLayer || [];
    root.gtag = root.gtag || function () { root.dataLayer.push(arguments); };
    loadScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id));
    root.gtag('js', new Date());
    root.gtag('config', id);
  }

  function send(metaEvent, gaEvent, params) {
    if (!state.started || isAdmin()) return;
    try {
      if (state.pixel && root.fbq) root.fbq('track', metaEvent, params.meta || {});
      if (state.ga && root.gtag) root.gtag('event', gaEvent, params.ga || {});
    } catch (_) { /* measurement must never break ordering */ }
  }

  function init(settings) {
    if (state.started) return;
    const pixel = /^\d{8,20}$/.test(settings?.metaPixelId || '') ? settings.metaPixelId : '';
    const ga = /^G-[A-Z0-9]{4,16}$/.test(settings?.ga4Id || '') ? settings.ga4Id : '';
    if ((!pixel && !ga) || isAdmin() || root.location.protocol !== 'https:') return;
    state.pixel = pixel; state.ga = ga; state.started = true;
    if (pixel) startPixel(pixel);
    if (ga) startGa(ga);
  }

  function viewService(service) {
    if (!service) return;
    const name = plainName(service.name);
    send('ViewContent', 'view_item', {
      meta: { content_name: name, content_ids: [service.id], content_type: 'product', currency: 'EGP' },
      ga: { currency: 'EGP', items: [{ item_id: service.id, item_name: name }] },
    });
  }

  function beginCheckout(service) {
    if (!service || state.checkoutSeen.has(service.id)) return;
    state.checkoutSeen.add(service.id);
    const name = plainName(service.name);
    send('InitiateCheckout', 'begin_checkout', {
      meta: { content_name: name, content_ids: [service.id], currency: 'EGP' },
      ga: { currency: 'EGP', items: [{ item_id: service.id, item_name: name }] },
    });
  }

  function purchase(order) {
    if (!order || !/^MOX-/.test(order.id || '')) return;
    const value = Math.max(0, Number(order.total) || 0);
    const items = (order.items || []).map(it => ({ item_id: it.serviceId, item_name: plainName(it.serviceName), price: Number(it.price) || 0, quantity: Number(it.quantity) || 1 }));
    contact('order');
    send('Purchase', 'purchase', {
      meta: { value, currency: 'EGP', content_ids: items.map(i => i.item_id), content_name: items.map(i => i.item_name).join('، ').slice(0, 200), content_type: 'product', num_items: items.length },
      ga: { transaction_id: order.id, value, currency: 'EGP', items },
    });
  }

  function contact(source) {
    send('Contact', 'generate_lead', { meta: { content_name: source || 'whatsapp' }, ga: { method: 'whatsapp', lead_source: source || 'whatsapp' } });
  }

  // WhatsApp links and the "talk to MOX" buttons (they open a WhatsApp chat) count as a contact.
  // Order buttons count only once WhatsApp really opened (see purchase()).
  document.addEventListener('click', event => {
    const target = event.target.closest?.('a[href^="https://wa.me/"], .contact-trigger');
    if (!target) return;
    contact(target.classList.contains('floating-whatsapp') ? 'floating-button' : (target.dataset.content || target.id || 'whatsapp'));
  }, true);

  root.MoxAnalytics = { init, viewService, beginCheckout, purchase, contact, get active() { return state.started; } };
})(window);
