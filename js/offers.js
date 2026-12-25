/** Honest value hints for service offers. Every number is computed from the catalog prices;
 * nothing here invents a discount. Pure functions, tested by tests/offers.test.cjs.
 */
(function (root) {
  'use strict';
  const MIN_SAVING_PCT = 3;
  // A bigger gap usually means a typing mistake in a quantity or price, so the group stays quiet.
  const MAX_SAVING_PCT = 60;
  const number = text => Number(String(text).replace(/,/g, ''));

  /** Months covered by a duration label, or 0 when the label is not a duration. */
  function months(label) {
    const text = String(label || '').trim();
    if (/^(?:شهر واحد|شهر)$/.test(text)) return 1;
    if (/^(?:سنة كاملة|سنة)$/.test(text)) return 12;
    const match = text.match(/^(\d+)\s*(?:شهور|أشهر|شهر)$/);
    return match ? Number(match[1]) : 0;
  }
  /** "1,630 كوينز" -> { amount: 1630, unit: 'كوينز' }; null when the label does not start with a quantity. */
  function quantity(label) {
    const match = String(label || '').trim().match(/^(\d[\d,]*(?:\.\d+)?)\s*(\D+)$/);
    const amount = match ? number(match[1]) : 0;
    return amount > 0 ? { amount, unit: match[2].trim() } : null;
  }
  const groupOf = plan => plan.group || 'العروض المتاحة';
  const usable = plan => plan.available !== false && Number.isFinite(plan.price) && plan.price > 0;

  function durationHints(plans, out) {
    const monthly = plans.find(p => months(p.label) === 1);
    for (const plan of plans) {
      const count = months(plan.label);
      if (count < 2) continue;
      const hint = { perMonth: plan.price / count };
      const saving = monthly ? monthly.price * count - plan.price : 0;
      if (saving >= 1) hint.saveAmount = Math.floor(saving);
      out.set(plan.id, hint);
    }
    markBest(plans, out, hint => hint.saveAmount ? 1 / hint.perMonth : 0);
  }
  function quantityHints(plans, out) {
    const parsed = plans.map(plan => ({ plan, q: quantity(plan.label) }));
    if (parsed.length < 2 || parsed.some(x => !x.q || x.q.unit !== parsed[0].q?.unit)) return;
    const smallest = parsed.reduce((a, b) => b.q.amount < a.q.amount ? b : a);
    const base = smallest.plan.price / smallest.q.amount;
    const savings = parsed.map(({ plan, q }) => [plan.id, Math.floor((1 - plan.price / q.amount / base) * 100 + 1e-9)]);
    if (savings.some(([, savePct]) => savePct > MAX_SAVING_PCT)) return;
    for (const [id, savePct] of savings) if (savePct >= MIN_SAVING_PCT) out.set(id, { savePct });
    markBest(plans, out, hint => hint.savePct || 0);
  }
  function markBest(plans, out, score) {
    let best = null, top = 0;
    for (const plan of plans) {
      const value = out.has(plan.id) ? score(out.get(plan.id)) : 0;
      if (value > top) { best = plan; top = value; }
    }
    if (best) out.get(best.id).best = true;
  }
  /** Pairs "X — شهر" with "X — سنة" when both groups sell the same tier label. */
  function yearlyHints(plans, out) {
    for (const plan of plans) {
      const match = groupOf(plan).match(/^(.*?)\s*—\s*سنة$/);
      if (!match) continue;
      const monthly = plans.find(p => p.label === plan.label && groupOf(p).replace(/\s*—\s*شهر$/, '') === match[1] && groupOf(p) !== match[1]);
      const hint = { perMonth: plan.price / 12 };
      const saving = monthly ? monthly.price * 12 - plan.price : 0;
      if (saving >= 1) hint.saveAmount = Math.floor(saving);
      out.set(plan.id, hint);
    }
  }

  /** Map of plan id -> { perMonth?, saveAmount?, savePct?, best? } for the plans on sale. */
  function hints(plans) {
    const out = new Map(), groups = new Map();
    const live = (plans || []).filter(usable);
    for (const plan of live) {
      if (!groups.has(groupOf(plan))) groups.set(groupOf(plan), []);
      groups.get(groupOf(plan)).push(plan);
    }
    yearlyHints(live, out);
    for (const list of groups.values()) {
      if (list.every(p => months(p.label))) durationHints(list, out);
      else quantityHints(list, out);
    }
    return out;
  }
  /** Tiles suit short quantities; durations and long names read better as full rows. */
  function layout(plans) {
    return plans.length <= 6 && plans.some(p => months(p.label) || String(p.label).length > 14 || p.note) || plans.length < 3 ? 'rows' : 'tiles';
  }

  /** Latin-only names keep their own direction inside Arabic lines; Arabic names follow the page. */
  function textHtml(text) {
    const safe = String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return /[\u0600-\u06ff]/.test(safe) ? safe : `<bdi>${safe}</bdi>`;
  }

  const api = { textHtml, months, quantity, hints, layout, groupOf };
  root.MoxOffers = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
