// Discount codes, measurement ids and the per-service pages.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const parserModule = require('../js/catalog-parser.js');
Object.assign(parserModule, require('../js/config.js'), require('../js/image.js'), require('../js/promo.js'));
const parser = parserModule.MoxCatalogParser;
const promo = parserModule.MoxPromo;
const source = fs.readFileSync(path.join(root, 'assets/catalog.js'), 'utf8');
const withSettings = extra => source.replace('"settings": {', `"settings": ${JSON.stringify(extra).slice(0, -1)},`);

test('discount codes are cleaned, found and applied', () => {
  const settings = parser.parse(withSettings({ promoCodes: [
    { code: ' mox10 ', type: 'percent', value: 10, minTotal: 100 },
    { code: 'GIFT50', type: 'amount', value: 50 },
    { code: 'OLD', type: 'percent', value: 20, expires: '2020-01-01' },
    { code: 'OFF', type: 'percent', value: 15, active: false },
  ] })).settings;
  assert.equal(settings.promoCodes[0].code, 'MOX10');
  assert.match(promo.find(settings, 'mox10', 50).error, /100/);
  const { promo: p } = promo.find(settings, 'MOX10', 295);
  assert.equal(promo.discountFor(p, 295), 30);
  assert.equal(promo.discountFor(promo.find(settings, 'gift50', 30).promo, 30), 30, 'never more than the total');
  assert.ok(promo.find(settings, 'OLD', 500).error);
  assert.ok(promo.find(settings, 'OFF', 500).error);
  assert.ok(promo.find(settings, 'NOPE', 500).error);
  assert.match(promo.describe(p, 30), /MOX10/);
});

test('bad discount codes are refused with a readable error', () => {
  assert.throws(() => parser.parse(withSettings({ promoCodes: [{ code: 'A', value: 10 }] })), /كود الخصم/);
  assert.throws(() => parser.parse(withSettings({ promoCodes: [{ code: 'MOX', value: 95 }] })), /90%/);
  assert.throws(() => parser.parse(withSettings({ promoCodes: [{ code: 'MOX', value: 5 }, { code: 'mox', value: 6 }] })), /متكرر/);
});

test('measurement ids keep a strict, script-safe format', () => {
  const s = parser.parse(withSettings({ metaPixelId: '123456789012345', ga4Id: 'g-ab12cd34ef' })).settings;
  assert.equal(s.metaPixelId, '123456789012345');
  assert.equal(s.ga4Id, 'G-AB12CD34EF');
  assert.throws(() => parser.parse(withSettings({ metaPixelId: '12"><script>' })), /Meta Pixel/);
  assert.throws(() => parser.parse(withSettings({ ga4Id: 'UA-1234' })), /G-/);
  const empty = parser.parse(source).settings;
  assert.equal(empty.metaPixelId, '');
  assert.deepEqual(empty.promoCodes, []);
});

test('discount appears in the WhatsApp order text', () => {
  const sandbox = { window: {} };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'js/order.js'), 'utf8'), sandbox);
  const utils = sandbox.window.MoxOrder;
  assert.ok(utils, 'order utilities load');
  const catalog = parser.parse(source);
  const service = catalog.services.find(s => s.id === 'pubg');
  const plan = service.plans.find(p => p.id === 'pubg-8');
  const text = utils.buildOrderText(catalog, service, plan, { orderCode: 'MOX-TEST-0001', promo: { line: 'كود الخصم: MOX10 (خصم 10% = 30 ج.م)', before: 295, total: 265 } });
  assert.match(text, /MOX10/);
  assert.match(text, /بعد الخصم: 265/);
});

test('every visible service has an up-to-date page and sitemap entry', () => {
  const catalog = parser.parse(source);
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const { orderable } = require('../tools/build-service-pages.cjs');
  const visible = catalog.services.filter(orderable);
  assert.ok(visible.length > 10);
  for (const service of visible) {
    const file = path.join(root, 'services', service.id, 'index.html');
    assert.ok(fs.existsSync(file), `missing page for ${service.id}; run node tools/build-service-pages.cjs`);
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /<h1>/);
    assert.match(html, new RegExp(`/#service/${service.id}"`));
    for (const plan of service.plans.filter(p => p.available !== false && p.price > 0)) {
      assert.ok(html.includes(`<bdi>${Number(plan.price).toLocaleString('en-US')}</bdi>`), `${service.id}: price ${plan.price} missing; rebuild the service pages`);
    }
    assert.ok(sitemap.includes(`/services/${service.id}/</loc>`), `${service.id} missing from sitemap.xml`);
  }
  for (const hidden of catalog.services.filter(s => !orderable(s))) {
    assert.ok(!fs.existsSync(path.join(root, 'services', hidden.id)), `hidden service ${hidden.id} should not have a page`);
  }
});
