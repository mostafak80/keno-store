const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/draft.js');
const { merge, changes } = globalThis.MoxDraft;
const copy = v => JSON.parse(JSON.stringify(v));
const plan = (id, price, extra) => ({ id, label: id, price, available: true, ...extra });
const catalog = () => ({
  updatedAt: '2026-12-01', settings: { tagline: 'أ', whatsapp: '20100', content: { a: '1' } }, categories: [{ id: 'games', name: 'ألعاب' }],
  paymentMethods: [{ id: 'cash', name: 'كاش', number: '010' }], featuredCard: { serviceId: 'pubg' },
  services: [{ id: 'pubg', name: 'ببجي', visible: true, plans: [plan('p1', 100), plan('p2', 200)] }, { id: 'netflix', name: 'نتفليكس', visible: true, plans: [plan('n1', 50)] }],
});

test('an untouched old draft never brings old prices back', () => {
  const base = catalog(), published = catalog();
  published.updatedAt = '2026-12-25'; published.services[0].plans[0].price = 130; published.services.push({ id: 'new', name: 'جديدة', plans: [] });
  const result = merge(base, copy(base), published);
  assert.deepEqual(result.data, published); assert.deepEqual(result.conflicts, []); assert.deepEqual(changes(published, result.data), []);
});

test('unpublished edits survive a newer published catalog', () => {
  const base = catalog(), draft = catalog(), published = catalog();
  published.updatedAt = '2026-12-25'; published.services[0].plans[0].price = 130; published.settings.whatsapp = '20155';
  draft.services[0].plans[1].price = 210; draft.settings.tagline = 'ب'; draft.settings.content.b = '2';
  draft.services[0].plans.push(plan('p3', 300)); draft.services = draft.services.filter(s => s.id !== 'netflix');
  const { data, conflicts } = merge(base, draft, published);
  assert.deepEqual(data.services.map(s => s.id), ['pubg']);
  assert.deepEqual(data.services[0].plans.map(p => p.price), [130, 210, 300]);
  assert.deepEqual([data.settings.tagline, data.settings.whatsapp, data.settings.content], ['ب', '20155', { a: '1', b: '2' }]);
  assert.equal(data.updatedAt, '2026-12-25'); assert.deepEqual(conflicts, []);
});

test('when both sides changed the same price the published one wins and is reported', () => {
  const base = catalog(), draft = catalog(), published = catalog();
  draft.services[0].plans[0].price = 90; published.services[0].plans[0].price = 130; draft.services.reverse();
  const { data, conflicts } = merge(base, draft, published);
  assert.equal(data.services.find(s => s.id === 'pubg').plans[0].price, 130);
  assert.deepEqual(conflicts, ['ببجي — p1']); assert.deepEqual(data.services.map(s => s.id), ['netflix', 'pubg'], 'my order is kept');
});

test('changes are described in plain language', () => {
  const base = catalog(), draft = catalog();
  assert.deepEqual(changes(base, draft), []);
  draft.services[0].plans[0].price = 1100; draft.services[1].visible = false; draft.paymentMethods[0].number = '011'; draft.settings.content.a = 'x';
  assert.deepEqual(changes(base, draft), ['ببجي (p1): من 100 إلى 1,100 ج.م', 'نتفليكس: هتختفي من المتجر', 'تعديل في طرق الدفع', 'تعديل في نصوص الموقع']);
});
