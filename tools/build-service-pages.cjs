#!/usr/bin/env node
/* Builds one search-friendly page per visible service (services/<id>/index.html),
   a services hub (services/index.html) and sitemap.xml from assets/catalog.js.
   Run after changing the bundled catalog:  node tools/build-service-pages.cjs
   Each page also loads the live catalog file, so prices refresh after a publish. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const guides = require('../js/service-guide.js');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://moxstore.vercel.app';
const OUT = path.join(ROOT, 'services');

function loadCatalog() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/catalog.js'), 'utf8'), sandbox);
  return sandbox.window.MOX_CATALOG;
}

const icons = (() => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/icons.js'), 'utf8'), sandbox);
  return sandbox.window.MOX_ICONS;
})();
const icon = name => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.check}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = n => Number(n).toLocaleString('en-US');
const splitName = name => {
  const [ar, en] = String(name).split(/\s+—\s+/);
  return { ar: ar || name, en: en && /[A-Za-z]/.test(en) ? en : '' };
};
const artFor = id => {
  const file = `assets/services-glass-v2/${id}-desktop.webp`;
  return fs.existsSync(path.join(ROOT, file)) ? `/${file}` : '/assets/og-image.jpg';
};
// Same rule as the store's ordering check (OrderUtils.isAvailable).
const orderable = service => service.visible !== false && service.available !== false && service.status !== 'unavailable';
const visiblePlans = service => (service.plans || []).filter(p => p.available !== false && Number(p.price) > 0);
// The "from" price, same rule as MoxSearch.minPrice: plans marked excludeFromStartingPrice don't set it.
const startingPrice = plans => {
  const counted = plans.filter(p => !p.excludeFromStartingPrice);
  return plans.length ? Math.min(...(counted.length ? counted : plans).map(p => p.price)) : 0;
};

function planRows(service) {
  const plans = visiblePlans(service);
  if (!plans.length) return '<p class="sp-quote">السعر حسب طلبك. ابعت التفاصيل على واتساب ونرد عليك بالسعر.</p>';
  const groups = [...new Set(plans.map(p => p.group || 'العروض المتاحة'))];
  return groups.map(group => `
      <h3>${esc(group)}</h3>
      <ul class="sp-plans">${plans.filter(p => (p.group || 'العروض المتاحة') === group).map(p => `
        <li><span class="sp-plan-label">${esc(p.label)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</span><b><bdi>${money(p.price)}</bdi> ج.م</b></li>`).join('')}
      </ul>`).join('');
}

function jsonLd(service, category, url, image) {
  const plans = visiblePlans(service);
  const { ar, en } = splitName(service.name);
  const data = [{
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: en ? `${ar} (${en})` : ar,
    description: service.description || '',
    image: SITE + image,
    url,
    brand: { '@type': 'Brand', name: 'MOX STORE' },
    category: category?.name || undefined,
    ...(plans.length ? {
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'EGP',
        lowPrice: startingPrice(plans),
        highPrice: Math.max(...plans.map(p => p.price)),
        offerCount: plans.length,
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: 'MOX STORE' },
        ...(service.guide ? { offers: plans.map(p => ({ '@type': 'Offer', name: `${en || ar} — ${p.label}`, price: p.price, priceCurrency: 'EGP', availability: 'https://schema.org/InStock', url })) } : {}),
      },
    } : {}),
  }, ...(service.guide?.faq?.length ? [{
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: service.guide.faq.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
  }] : []), {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'MOX STORE', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'كل الخدمات', item: SITE + '/services/' },
      { '@type': 'ListItem', position: 3, name: ar, item: url },
    ],
  }];
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function layout({ title, description, url, image, body, ld, extraScripts = '' }) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#131111">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ar_EG">
  <meta property="og:site_name" content="MOX STORE">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${SITE}${image}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/png" href="/assets/icons/favicon.png">
  <link rel="preload" href="/assets/cairo-v2.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/service-page.css">
  <script type="application/ld+json">${ld}</script>
</head>
<body>
  <header class="sp-header"><div class="sp-wrap">
    <a class="sp-brand" href="/" aria-label="MOX STORE — الصفحة الرئيسية"><img src="/assets/logo.png" width="600" height="168" alt="MOX STORE"></a>
    <a class="sp-btn sp-btn-ghost" href="/#catalog">كل الخدمات</a>
  </div></header>
  <main class="sp-wrap">${body}
  </main>
  <footer class="sp-footer"><div class="sp-wrap">
    <p>MOX STORE — كل خدماتك الرقمية في مكان واحد. الدفع بفودافون كاش وإنستاباي وتيلدا (Telda).</p>
    <p class="sp-legal">أسماء المنصات والألعاب علامات تجارية لأصحابها؛ MOX متجر مستقل لتقديم الخدمات.</p>
  </div></footer>${extraScripts}
</body>
</html>
`;
}

/** Duration picker with the total, the monthly average and a WhatsApp button for the current choice. */
function guidedPrices(service, catalog) {
  const first = visiblePlans(service)[0];
  return `
      <section class="sp-prices sp-picker" id="spPicker" aria-labelledby="prices-title">
        <h2 id="prices-title">اختار المدة</h2>
        <fieldset class="sp-choices" id="spPlans"><legend class="sp-sr">مدد الاشتراك والأسعار</legend>${guides.plansHtml(service, first.id)}
        </fieldset>
        <div class="sp-pick-bar">
          <p class="sp-pick" aria-live="polite"><span id="spPickLabel">${esc(first.label)}</span><b><bdi id="spPickPrice">${money(first.price)}</bdi> جنيه</b></p>
          <a class="sp-btn sp-btn-wa" id="spPickWa" href="${esc(guides.whatsappUrl(service, first, catalog.settings))}" rel="noopener" target="_blank">${icon('message-circle')}<span>${service.guide.askFirst ? 'اسأل على واتساب' : 'اطلب على واتساب'}</span></a>
        </div>
        <p class="sp-hint">السعر إجمالي المدة كلها بالجنيه المصري. <a id="spPickOrder" href="/#service/${encodeURIComponent(service.id)}">أو اطلب من صفحة الطلب في المتجر</a></p>
      </section>`;
}
const guideSections = service => guides.sections(service.guide, icon).map(section => `
      <section class="sp-guide" id="${section.id}" aria-labelledby="${section.id}-title"><h2 id="${section.id}-title">${section.title}</h2>${section.html}</section>`).join('');

function servicePage(service, catalog) {
  const category = catalog.categories.find(c => c.id === service.category);
  const { ar, en } = splitName(service.name);
  const url = `${SITE}/services/${service.id}/`;
  const image = artFor(service.id);
  const plans = visiblePlans(service);
  const from = startingPrice(plans);
  const guided = Boolean(service.guide && plans.length);
  const title = guided && service.guide.seoTitle ? `${service.guide.seoTitle} | MOX STORE` : `${ar}${en ? ` | ${en}` : ''} — الأسعار والعروض | MOX STORE`;
  const description = guided && service.guide.seoDescription ? `${service.guide.seoDescription} يبدأ من ${money(from)} جنيه.` : `${service.description || ar} ${from ? `يبدأ من ${money(from)} جنيه.` : ''} اطلب من MOX STORE وادفع بفودافون كاش أو إنستاباي أو تيلدا (Telda)، والتنفيذ ومتابعة الطلب على واتساب.`.replace(/\s+/g, ' ').trim();
  const wa = String(catalog.settings?.whatsapp || '').replace(/\D/g, '');
  const waText = encodeURIComponent(`أهلًا MOX STORE، عايز أطلب ${ar}.`);
  const notes = (service.notes || []).filter(Boolean);
  const body = `
    <nav class="sp-crumbs" aria-label="مسار الصفحة"><a href="/">الرئيسية</a><span aria-hidden="true">‹</span><a href="/services/">كل الخدمات</a><span aria-hidden="true">‹</span><span>${esc(ar)}</span></nav>
    <article class="sp-service" data-service-id="${esc(service.id)}">
      <div class="sp-hero">
        <img class="sp-art" src="${image}" width="480" height="480" alt="${esc(ar)}" decoding="async">
        <div class="sp-intro">
          ${category ? `<span class="sp-eyebrow">${esc(category.name)}</span>` : ''}
          <h1>${esc(ar)}${en ? ` <span lang="en" dir="ltr">${esc(en)}</span>` : ''}</h1>
          <p>${esc(service.description || '')}</p>
          ${from ? `<p class="sp-from" id="spFrom">يبدأ من <b><bdi>${money(from)}</bdi> جنيه</b></p>` : ''}
          <div class="sp-actions">
            ${guided ? '<a class="sp-btn sp-order" href="#spPicker">اختار المدة واطلب</a>' : `<a class="sp-btn sp-order" href="/#service/${encodeURIComponent(service.id)}">اطلب الآن من المتجر</a>`}
            ${wa && !guided ? `<a class="sp-btn sp-btn-wa" href="https://wa.me/${wa}?text=${waText}" rel="noopener" target="_blank">اسأل على واتساب</a>` : ''}
          </div>
        </div>
      </div>
      ${guided ? guidedPrices(service, catalog) + guideSections(service) : `<section class="sp-prices" aria-labelledby="prices-title">
        <h2 id="prices-title">الأسعار والعروض</h2>
        <div id="spPlans">${planRows(service)}
        </div>
        <p class="sp-hint">الأسعار بالجنيه المصري، والسعر النهائي بيتأكد معاك على واتساب قبل الدفع.</p>
      </section>
      ${notes.length ? `<section class="sp-notes" aria-labelledby="notes-title"><h2 id="notes-title">قبل ما تطلب</h2><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}
      <section class="sp-steps" aria-labelledby="steps-title">
        <h2 id="steps-title">إزاي تطلب؟</h2>
        <ol><li>اختار العرض المناسب من المتجر.</li><li>اكتب بيانات الشحن المطلوبة.</li><li>ادفع وابعت إيصال التحويل على واتساب، ونبدأ التنفيذ.</li></ol>
      </section>`}
    </article>`;
  return layout({
    title, description, url, image, body,
    ld: jsonLd(service, category, url, image),
    extraScripts: '\n  <script src="/assets/catalog.js" defer></script>\n' + (guided ? '  <script src="/js/offers.js" defer></script>\n  <script src="/js/service-guide.js" defer></script>\n' : '') + '  <script src="/assets/service-page.js" defer></script>',
  });
}

function hubPage(services, catalog) {
  const url = `${SITE}/services/`;
  const cards = catalog.categories.map(category => {
    const list = services.filter(s => s.category === category.id);
    if (!list.length) return '';
    return `
    <section class="sp-hub-group" aria-labelledby="cat-${esc(category.id)}">
      <h2 id="cat-${esc(category.id)}">${esc(category.name)}</h2>
      <ul class="sp-hub-grid">${list.map(s => {
        const { ar, en } = splitName(s.name);
        const plans = visiblePlans(s);
        const from = startingPrice(plans);
        return `
        <li><a href="/services/${esc(s.id)}/"><img src="${artFor(s.id).replace('-desktop.webp', '.webp')}" width="240" height="240" alt="" loading="lazy" decoding="async"><b>${esc(ar)}</b>${en ? `<small lang="en" dir="ltr">${esc(en)}</small>` : ''}<span>${from ? `من <bdi>${money(from)}</bdi> ج.م` : 'السعر حسب الطلب'}</span></a></li>`;
      }).join('')}
      </ul>
    </section>`;
  }).join('');
  const body = `
    <nav class="sp-crumbs" aria-label="مسار الصفحة"><a href="/">الرئيسية</a><span aria-hidden="true">‹</span><span>كل الخدمات</span></nav>
    <h1 class="sp-hub-title">كل خدمات MOX STORE</h1>
    <p class="sp-hub-lead">شحن ألعاب، اشتراكات، ودفع إلكتروني. اختار الخدمة وشوف كل أسعارها.</p>${cards}`;
  const ld = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'خدمات MOX STORE',
    itemListElement: services.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/services/${s.id}/`, name: splitName(s.name).ar })),
  }).replace(/</g, '\\u003c');
  return layout({ title: 'كل الخدمات والأسعار | MOX STORE', description: 'كل خدمات MOX STORE وأسعارها: شحن ببجي وفري فاير وروبلوكس، اشتراكات نتفليكس وشاهد وIPTV، وغيرها. الدفع بفودافون كاش وإنستاباي وتيلدا (Telda).', url, image: '/assets/og-image.jpg', body, ld });
}

function sitemap(services, today) {
  const urls = [{ loc: `${SITE}/`, freq: 'daily', priority: '1.0' }, { loc: `${SITE}/services/`, freq: 'weekly', priority: '0.8' }]
    .concat(services.map(s => ({ loc: `${SITE}/services/${s.id}/`, freq: 'weekly', priority: '0.7' })));
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>
`;
}

function build() {
  const catalog = loadCatalog();
  const services = catalog.services.filter(s => orderable(s) && /^[a-z0-9-]+$/.test(s.id));
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const service of services) {
    fs.mkdirSync(path.join(OUT, service.id), { recursive: true });
    fs.writeFileSync(path.join(OUT, service.id, 'index.html'), servicePage(service, catalog));
  }
  fs.writeFileSync(path.join(OUT, 'index.html'), hubPage(services, catalog));
  const today = String(catalog.updatedAt || new Date().toISOString()).slice(0, 10);
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap(services, today));
  return services.length;
}

if (require.main === module) console.log(`Service pages: ${build()}`);
module.exports = { build, loadCatalog, visiblePlans, orderable, SITE };
