const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const context = { window: {}, URL, TextEncoder, console };
vm.createContext(context);
for (const file of ['js/config.js', 'js/service-art.js', 'js/order.js', 'js/catalog-parser.js', 'js/offers.js', 'js/service-guide.js', 'js/search.js', 'assets/catalog.js']) vm.runInContext(read(file), context);
const { MoxGuide, MoxCatalogParser, MoxSearch, MOX_ICONS, MoxServiceArt } = context.window;
const catalog = MoxCatalogParser.parse(MoxCatalogParser.serialize(context.window.MOX_CATALOG));
const service = id => catalog.services.find(s => s.id === id);
const PRICES = {
  'google-ai-pro': { 'شهر واحد': 300, '6 شهور': 1450, 'سنة كاملة': 2450 },
  capcut: { 'شهر واحد': 220, '3 شهور': 480, '6 شهور': 1050 }
};

test('the owner\'s six prices are the only prices, in the catalog, the pages and the search data', () => {
  for (const [id, prices] of Object.entries(PRICES)) {
    const s = service(id), values = Object.values(prices);
    assert.deepEqual(Object.fromEntries(s.plans.map(p => [p.label, p.price])), prices);
    assert.equal(MoxSearch.minPrice(s), Math.min(...values));
    const page = read(`services/${id}/index.html`);
    for (const value of values) assert.ok(page.includes(`<b><bdi>${value.toLocaleString('en-US')}</bdi></b> جنيه`), `${id} ${value}`);
    const [product, faq] = JSON.parse(page.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    assert.deepEqual(product.offers.offers.map(o => o.price), values);
    assert.deepEqual([product.offers.lowPrice, product.offers.highPrice, product.offers.priceCurrency], [Math.min(...values), Math.max(...values), 'EGP']);
    assert.equal(faq.mainEntity.length, s.guide.faq.length);
    assert.ok(read('services/index.html').includes(`/services/${id}/`) && read('sitemap.xml').includes(`/services/${id}/`));
  }
  assert.ok(!catalog.services.some(s => s.id !== 'google-ai-pro' && s.plans.some(p => /AI Pro/.test(p.group + p.label))), 'Google AI Pro is sold in one place only');
});
test('monthly averages come from the prices and the badge from the unrounded lowest one', () => {
  const averages = id => [...service(id).plans.map(p => MoxGuide.averageText(p))];
  assert.deepEqual(averages('google-ai-pro'), ['300 ج.م في الشهر', 'نحو 241.67 ج.م في الشهر', 'نحو 204.17 ج.م في الشهر']);
  assert.deepEqual(averages('capcut'), ['220 ج.م في الشهر', '160 ج.م في الشهر', '175 ج.م في الشهر']);
  assert.equal(MoxGuide.bestPlan(service('google-ai-pro').plans).label, 'سنة كاملة');
  assert.equal(MoxGuide.bestPlan(service('capcut').plans).label, '3 شهور');
  const plan = (label, price, extra) => ({ id: label, label, price, ...extra });
  assert.equal(MoxGuide.bestPlan([plan('3 شهور', 300.01), plan('6 شهور', 600.01)]).label, '6 شهور', 'compares before rounding');
  assert.equal(MoxGuide.bestPlan([plan('شهر واحد', 100), plan('3 شهور', 200, { available: false })]), null, 'hidden offers never win');
  assert.equal(MoxGuide.bestPlan([plan('شهر واحد', 100), plan('3 شهور', 300)]), null, 'no badge when every month costs the same');
});
test('the WhatsApp message follows the service, the duration and the total', () => {
  for (const id of Object.keys(PRICES)) for (const plan of service(id).plans) {
    const url = new URL(MoxGuide.whatsappUrl(service(id), plan, catalog.settings));
    assert.equal(url.origin + url.pathname, `https://wa.me/${catalog.settings.whatsapp}`);
    const text = url.searchParams.get('text');
    assert.ok(text.includes(service(id).name) && text.includes(`المدة: ${plan.label}`) && text.includes(`السعر الإجمالي: ${plan.price.toLocaleString('en-US')} جنيه`), text);
  }
});
test('a service can ask first: its own question replaces the usual one', () => {
  const s = service('capcut');
  assert.match(MoxGuide.message({ ...s, guide: { ...s.guide, askFirst: 'سؤال قبل الدفع؟' } }, s.plans[0]), /سؤال قبل الدفع؟$/);
  assert.match(MoxGuide.message(s, s.plans[0]), /خطوات التفعيل والدفع؟$/);
});
test('CapCut Pro is described as a ready account everywhere', () => {
  const page = read('services/capcut/index.html');
  assert.match(page, /حساب جاهز/);
  assert.doesNotMatch(page + JSON.stringify(service('capcut')), /نوع الاشتراك وطريقة التفعيل|قبل أي تحويل/);
});
test('Google AI Pro is offered inside and outside Egypt, and asks for the country before paying', () => {
  for (const text of [read('services/google-ai-pro/index.html'), JSON.stringify(service('google-ai-pro'))]) {
    assert.match(text, /متاح في مصر وبره مصر/);
    assert.match(text, /قولنا بلدك على واتساب قبل الدفع/);
    assert.doesNotMatch(text, /نفس بلد/);
  }
});
test('guides survive an admin publish, use real icons and art, and keep the store wording', () => {
  vm.runInContext(read('assets/icons.js'), context);
  for (const id of Object.keys(PRICES)) {
    const s = service(id);
    assert.deepEqual(JSON.parse(JSON.stringify(s.guide)), JSON.parse(JSON.stringify({ ...context.window.MOX_CATALOG.services.find(x => x.id === id).guide })));
    for (const item of [...s.guide.features, ...s.guide.notices]) assert.ok(context.window.MOX_ICONS[item.icon], `${id}: ${item.icon}`);
    for (const file of [MoxServiceArt.desktop(id), MoxServiceArt.mobile(id)]) assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.doesNotMatch(JSON.stringify(s), /باق[ةا]|فيزا|visa/i);
  }
  assert.equal(service('pubg').guide, undefined);
  assert.throws(() => MoxCatalogParser.validate({ ...context.window.MOX_CATALOG, services: [{ ...service('capcut'), guide: { features: [{ icon: 'x' }] } }] }));
});
test('guide text is escaped and Latin names keep their own direction', () => {
  assert.equal(MoxGuide.text('لحد 4K و60FPS.'), 'لحد <bdi>4K</bdi> و<bdi>60FPS</bdi>.');
  assert.equal(MoxGuide.text('جوه CapCut.'), 'جوه <bdi>CapCut</bdi>.');
  assert.equal(MoxGuide.text('<b>&"'), '&lt;<bdi>b</bdi>&gt;&amp;&quot;');
});
test('search finds both services in Arabic and English', () => {
  const ids = query => MoxSearch.filter(catalog, { query }).map(s => s.id);
  for (const q of ['Google AI Pro', 'جيميني برو', 'NotebookLM', 'نانو بنانا']) assert.ok(ids(q).includes('google-ai-pro'), q);
  for (const q of ['capcut', 'كاب كات', 'كابكات', 'مونتاج']) assert.ok(ids(q).includes('capcut'), q);
});
