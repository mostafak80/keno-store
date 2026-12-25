const test = require('node:test');
const assert = require('node:assert/strict');
const { months, quantity, hints, layout, textHtml } = require('../js/offers.js');
const plan = (id, label, price, group = 'x', extra = {}) => ({ id, label, price, group, available: true, ...extra });

test('reads durations and quantities from offer labels', () => {
  assert.deepEqual(['شهر واحد', '3 شهور', 'سنة كاملة', 'فردي', '325 شدة'].map(months), [1, 3, 12, 0, 0]);
  assert.deepEqual(quantity('1,630 كوينز'), { amount: 1630, unit: 'كوينز' });
  assert.equal(quantity('شحنة 43.99 ج.م'), null);
  assert.equal(quantity('العضوية الأسبوعية — 450 جوهرة'), null);
});
test('duration savings compare with paying the monthly price', () => {
  const h = hints([plan('a', 'شهر واحد', 120), plan('b', '3 شهور', 350), plan('c', '6 شهور', 690), plan('d', 'سنة كاملة', 1500)]);
  assert.equal(h.has('a'), false);
  assert.equal(h.get('b').saveAmount, 10);
  assert.equal(h.get('c').saveAmount, 30);
  assert.equal(h.get('c').best, true);
  assert.equal(h.get('d').saveAmount, undefined, 'a dearer year never claims a saving');
});
test('no saving is claimed when the monthly price is not on sale', () => {
  const h = hints([plan('b', '3 شهور', 290), plan('c', '6 شهور', 450)]);
  assert.equal(h.get('b').saveAmount, undefined);
  assert.equal([...h.values()].some(x => x.best), false);
});
test('quantity savings compare with the smallest quantity in the same group', () => {
  const h = hints([plan('a', '30 شدة', 35), plan('b', '60 شدة', 60), plan('c', '90 شدة', 95), plan('off', '900 شدة', 1, 'x', { available: false })]);
  assert.equal(h.get('b').savePct, 14);
  assert.equal(h.get('b').best, true);
  assert.equal(h.get('c').savePct, 9);
  assert.equal(h.has('off'), false);
  assert.equal(hints([plan('a', '1$', 70), plan('b', '10$', 690)]).size, 0, 'tiny differences stay quiet');
  assert.equal(hints([plan('a', '100 ذهب', 70), plan('b', '500 جوهرة', 100)]).size, 0, 'different units are not compared');
  assert.equal(hints([plan('a', '100 ذهب', 70), plan('b', '300 ذهب', 180), plan('c', '9,000 ذهب', 200)]).size, 0, 'an implausible gap stays quiet');
});
test('yearly groups compare with twelve months of the same tier', () => {
  const h = hints([plan('m', 'Standard', 240, 'OSN+ — شهر'), plan('y', 'Standard', 2365, 'OSN+ — سنة'), plan('p', 'Premium', 3335, 'OSN+ — سنة')]);
  assert.equal(h.get('y').saveAmount, 515);
  assert.equal(h.get('p').saveAmount, undefined);
});
test('layout and text direction', () => {
  assert.equal(layout([plan('a', 'شهر واحد', 1), plan('b', '3 شهور', 2), plan('c', 'سنة كاملة', 3)]), 'rows');
  assert.equal(layout([1, 2, 3, 4].map(n => plan('p' + n, n + ' شدة', n))), 'tiles');
  assert.equal(textHtml('Premium'), '<bdi>Premium</bdi>');
  assert.equal(textHtml('3 شهور'), '3 شهور');
  assert.equal(textHtml('<b>'), '<bdi>&lt;b&gt;</bdi>');
});
test('every hint in the live catalog matches its own prices', () => {
  global.window = {}; require('../assets/catalog.js');
  for (const service of global.window.MOX_CATALOG.services) {
    const h = hints(service.plans);
    for (const p of service.plans) {
      const x = h.get(p.id); if (!x) continue;
      if (x.saveAmount) assert.ok(x.saveAmount > 0 && Math.abs(x.perMonth - p.price / (months(p.label) > 1 ? months(p.label) : 12)) < 1e-9, `${service.id} ${p.label}`);
      if (x.savePct) assert.ok(x.savePct <= 60, `${service.id} ${p.label} ${x.savePct}%`);
    }
  }
});
