'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ui = require('../js/storefront.js');
const context = { window: {}, URL, TextEncoder };
vm.createContext(context);
for (const file of ['js/config.js','js/catalog-parser.js','js/search.js','js/order.js','assets/catalog.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const raw = context.window.MOX_CATALOG;
const catalog = context.window.MoxCatalogParser.validate(raw);
const clone = v => JSON.parse(JSON.stringify(v));
test('bilingual service names migrate saved defaults while preserving owner edits', () => {
  for (const service of catalog.services) assert.match(service.name, /[\u0600-\u06ff].* — [A-Za-z]/);
  const saved = clone(catalog), netflix = saved.services.find(s => s.id === 'netflix');
  netflix.name = 'نتفليكس — أفلام ومسلسلات';
  assert.equal(context.window.MoxCatalogParser.validate(saved).services.find(s => s.id === 'netflix').name, 'نتفليكس — Netflix');
  netflix.name = 'عرض نتفليكس الخاص — Netflix Family';
  assert.equal(context.window.MoxCatalogParser.validate(saved).services.find(s => s.id === 'netflix').name, netflix.name);
});
test('saved public copy uses offer terminology without changing payment identities or prices', () => {
  const saved=clone(catalog);
  saved.settings.content={'review-edit-plan-0':'تعديل الباقة','plans-label':'كل الباقات'};
  saved.services[0].plans[0].label='باقة 60 شدة';
  saved.paymentMethods[0].accountName='باقة';
  const updated=context.window.MoxCatalogParser.validate(saved);
  assert.equal(updated.settings.content['review-edit-plan-0'],'تعديل العرض');
  assert.equal(updated.settings.content['plans-label'],'كل العروض');
  assert.equal(updated.services[0].plans[0].label,'عرض 60 شدة');
  assert.equal(updated.services[0].plans[0].price,saved.services[0].plans[0].price);
  assert.equal(updated.paymentMethods[0].accountName,'باقة');
});
test('existing catalog validates and all plan prices survive validation', () => {
  assert.equal(catalog.services.length, raw.services.length);
  for (const s of raw.services) for (const p of s.plans || []) {
    assert.equal(catalog.services.find(x => x.id === s.id).plans.find(x => x.id === p.id).price, p.price);
  }
});
test('three payment methods retain exact existing account details', () => {
  assert.deepEqual(Array.from(catalog.paymentMethods, m => m.id), ['vodafone-cash','instapay','telda']);
  for (const p of catalog.paymentMethods) {
    const original = raw.paymentMethods.find(m => m.id === p.id);
    assert.equal(p.number, original.number);
    assert.equal(p.link, original.link);
    assert.equal(p.enabled, true);
  }
});
test('picks use distinct available services and actual cheapest available plans', () => {
  const picks = ui.selectPicks(catalog);
  assert.equal(picks.length, 4);
  assert.equal(new Set(picks.map(p => p.service.id)).size, 4);
  assert.ok(picks.some(p => p.service.category === 'entertainment'));
  for (const {service, plan} of picks) {
    assert.equal(plan.price, Math.min(...service.plans.filter(p => p.available).map(p => p.price)));
    assert.ok(service.visible && plan.available);
  }
});
test('price edits immediately flow into picks without copying prices into UI state', () => {
  const edited = clone(catalog);
  const pubg = edited.services.find(s => s.id === 'pubg');
  pubg.plans[0].price = 7.25;
  assert.equal(ui.selectPicks(edited).find(x => x.service.id === 'pubg').plan.price, 7.25);
});
test('hidden and unavailable services never become promoted offers', () => {
  const edited = clone(catalog);
  edited.services[0].visible = false;
  edited.services[1].available = false;
  edited.services[2].status = 'unavailable';
  const excluded = new Set(edited.services.slice(0,3).map(s => s.id));
  assert.ok(ui.selectPicks(edited, 100).every(p => !excluded.has(p.service.id)));
});
test('unavailable and invalid prices are excluded from cheapest plan', () => {
  assert.equal(ui.lowestPlan({plans:[{price:1,available:false},{price:0,available:true},{price:NaN,available:true},{price:6.5,available:true}]}).price, 6.5);
  assert.equal(ui.lowestPlan({plans:[]}), null);
});
test('empty catalog produces safe empty collections and picks', () => {
  assert.deepEqual(ui.selectPicks({services:[]}), []);
  assert.deepEqual(ui.collections({services:[],categories:[]}), []);
});
test('selectors do not mutate catalog ordering, prices or settings', () => {
  const before = JSON.stringify(catalog);
  ui.selectPicks(catalog); ui.collections(catalog);
  assert.equal(JSON.stringify(catalog), before);
});
test('collection counts respect visibility and custom categories', () => {
  const source = {categories:[{id:'new',name:'جديد'},{id:'empty',name:'فارغ'}],services:[{category:'new',visible:true},{category:'new',visible:false}]};
  assert.deepEqual(ui.collections(source), [{id:'new',name:'جديد',count:1}]);
});
test('every social account of the store is linked from the footer and the search data', () => {
  const settings = context.window.MoxCatalogParser.validate(clone(catalog)).settings;
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [name, url] of [['facebook', 'https://www.facebook.com/hawatozher'], ['instagram', 'https://www.instagram.com/mox_store22'], ['tiktok', 'https://www.tiktok.com/@mox_store']]) {
    assert.equal(settings[name], url);
    assert.equal(settings[`${name}Enabled`], true);
    assert.ok(page.match(/"sameAs": \[[^\]]*\]/)[0].includes(`"${url}"`), name);
  }
});
test('Arabic and English search remain functional', () => {
  const search = context.window.MoxSearch;
  assert.ok(search.filter(catalog, {query:'ببجي'}).some(s => s.id === 'pubg'));
  assert.ok(search.filter(catalog, {query:'Fortnite'}).some(s => s.id === 'fortnite'));
});
test('Google One is its own service, Google AI Plus is gone and old Gemini links lead to Google AI Pro', () => {
  const { MoxSearch, MoxCatalogParser } = context.window;
  const published = MoxCatalogParser.parse(MoxCatalogParser.serialize(catalog));
  for (const data of [catalog, published]) {
    assert.ok(!data.services.some(s => s.id === 'gemini' || /AI Plus/i.test(JSON.stringify(s))));
    const one = data.services.find(s => s.id === 'google-one');
    assert.deepEqual([...one.plans.map(p => p.price)], [135]);
    assert.equal(MoxSearch.minPrice(one), 135);
  }
  const found = query => MoxSearch.filter(catalog, { query }).map(s => s.id);
  for (const q of ['جيميني', 'Gemini']) assert.ok(found(q).includes('google-ai-pro'), q);
  assert.ok(found('Google One').includes('google-one'));
  // Vercel doesn't match a trailing slash with ":path*", so both spellings are listed.
  const { redirects } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  for (const source of ['/services/gemini', '/services/gemini/']) assert.equal(redirects.find(r => r.source === source)?.destination, '/services/google-ai-pro/', source);
  assert.ok(!fs.existsSync('services/gemini'), 'a leftover page would win over the redirect');
});
test('a plan marked excludeFromStartingPrice never sets the "from" price', () => {
  const { MoxSearch } = context.window;
  const extra = { price: 5, available: true, excludeFromStartingPrice: true };
  assert.equal(MoxSearch.minPrice({ plans: [extra, { price: 9, available: true }] }), 9);
  assert.equal(MoxSearch.minPrice({ plans: [extra] }), 5, 'a service left with only such plans still shows a price');
});
test('WhatsApp order keeps service, current plan price and each selected payment method', () => {
  const service = catalog.services.find(s => s.id === 'pubg');
  const plan = service.plans[0];
  for (const method of catalog.paymentMethods) {
    const text = context.window.MoxOrder.buildOrderText(catalog, service, plan, {paymentMethod:method,orderCode:'MOX-TEST',customerAccount:'123456789'});
    assert.ok(text.includes(method.name)); assert.ok(text.includes(method.number));
    assert.ok(text.includes(plan.label)); assert.ok(text.includes(String(plan.price)));
    assert.ok(!text.includes('تم التحويل بالفعل'));
  }
});
test('catalog import/export preserves all three payment methods and plan prices', () => {
  const serialized = context.window.MoxCatalogParser.serialize(catalog);
  const target = {window:{}}; vm.createContext(target); vm.runInContext(serialized,target);
  assert.equal(target.window.MOX_CATALOG.paymentMethods.length,3);
  assert.equal(JSON.stringify(target.window.MOX_CATALOG.services.map(s => s.plans.map(p=>p.price))), JSON.stringify(catalog.services.map(s => s.plans.map(p=>p.price))));
});

test('featured card layout survives catalog export and rejects invalid sizing', () => {
  const edited = clone(catalog);
  Object.assign(edited.featuredCard, {enabled:false, size:'compact', widthPercent:75});
  const serialized = context.window.MoxCatalogParser.serialize(edited);
  const target = {window:{}}; vm.createContext(target); vm.runInContext(serialized,target);
  const card = context.window.MoxCatalogParser.validate(target.window.MOX_CATALOG).featuredCard;
  assert.equal(card.enabled,false); assert.equal(card.size,'compact'); assert.equal(card.widthPercent,75);
  for (const [input,expected] of [[500,100],[-1,60],[null,100],['90%;color:red',100]]) {
    Object.assign(edited.featuredCard, {size:'invalid',widthPercent:input});
    const normalized=context.window.MoxCatalogParser.validate(edited).featuredCard;
    assert.equal(normalized.size,'standard'); assert.equal(normalized.widthPercent,expected);
  }
});

test('TikTok ad landing page stays free of money-transfer and price links', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'tiktok', 'ad', 'index.html'), 'utf8');
  assert.ok(page.includes('https://wa.me/201553881311?text=') && page.includes(encodeURIComponent('شفت إعلانكم على تيك توك')));
  assert.ok(!page.includes('دفع وتحويل') && !page.includes('href="/"'));
  // links-page.js hides .tiktok before it wires the in-app WhatsApp help.
  assert.ok(page.includes('class="link tiktok"'));
});
