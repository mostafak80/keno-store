/* MOX STORE — admin drafts: what changed, and how an unpublished draft joins a newer published catalog. */
(function (root) {
  'use strict';
  const eq = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const isList = v => Array.isArray(v) && v.every(item => isObject(item) && item.id);
  const byId = list => new Map(list.map(item => [item.id, item]));
  const title = item => item?.name || item?.label || item?.id || '';

  function mergeList(base, mine, theirs, name, conflicts) {
    const b = byId(base), m = byId(mine), t = byId(theirs), merged = new Map();
    for (const [id, item] of t) {
      const label = [name, title(item)].filter(Boolean).join(' — ');
      if (m.has(id)) merged.set(id, b.has(id) ? merge3(b.get(id), m.get(id), item, label, conflicts) : item);
      else if (!b.has(id)) merged.set(id, item);                       // added in the published copy
      else if (!eq(item, b.get(id))) { conflicts.push(label); merged.set(id, item); } // removed here, edited there
    }
    for (const [id, item] of m) if (!t.has(id)) {
      if (!b.has(id)) merged.set(id, item);                            // added in the draft
      else if (!eq(item, b.get(id))) conflicts.push([name, title(item)].filter(Boolean).join(' — '));
    }
    const reordered = !eq(mine.filter(i => b.has(i.id)).map(i => i.id), base.filter(i => m.has(i.id)).map(i => i.id));
    const first = reordered ? mine : theirs, second = reordered ? theirs : mine;
    const order = [...new Set([...first, ...second].map(i => i.id))];
    return order.filter(id => merged.has(id)).map(id => merged.get(id));
  }

  function merge3(base, mine, theirs, name, conflicts) {
    if (eq(mine, base) || eq(mine, theirs)) return theirs;
    if (eq(theirs, base)) return mine;
    if (isList(base) && isList(mine) && isList(theirs)) return mergeList(base, mine, theirs, name, conflicts);
    if (isObject(base) && isObject(mine) && isObject(theirs)) {
      const result = {};
      for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
        const value = merge3(base[key], mine[key], theirs[key], name, conflicts);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    conflicts.push(name || 'إعدادات المتجر'); // Same value edited on both sides: the published one wins.
    return theirs;
  }

  /** Re-applies the edits made between `base` and `draft` on top of the newer `published` catalog. */
  function merge(base, draft, published) {
    const conflicts = [];
    const strip = data => ({ ...data, updatedAt: published.updatedAt });
    const data = merge3(strip(base), strip(draft), published, '', conflicts);
    return { data: JSON.parse(JSON.stringify(data)), conflicts: [...new Set(conflicts)] };
  }

  const price = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  /** One plain sentence per change, for the draft status and the publish confirmation. */
  function changes(base, draft) {
    if (!base || !draft) return [];
    const lines = [], old = byId(base.services), now = byId(draft.services);
    for (const [id, service] of now) {
      const before = old.get(id);
      if (!before) { lines.push(`خدمة جديدة: ${service.name}`); continue; }
      if (eq(before, service)) continue;
      const count = lines.length, plans = byId(before.plans);
      if (before.visible !== service.visible || (before.available !== false) !== (service.available !== false)) {
        lines.push(`${service.name}: ${!service.visible ? 'هتختفي من المتجر' : service.available === false ? 'هتبقى غير متاحة' : 'هتظهر للعملاء'}`);
      }
      for (const plan of service.plans) {
        const was = plans.get(plan.id);
        if (!was) lines.push(`${service.name}: عرض جديد ${plan.label} بسعر ${price(plan.price)} ج.م`);
        else if (was.price !== plan.price) lines.push(`${service.name} (${plan.label}): من ${price(was.price)} إلى ${price(plan.price)} ج.م`);
        else if (was.available !== plan.available) lines.push(`${service.name} (${plan.label}): ${plan.available ? 'بقى متاح' : 'بقى غير متاح'}`);
        else if (!eq(was, plan)) lines.push(`${service.name} (${plan.label}): تعديل في بيانات العرض`);
      }
      const kept = byId(service.plans);
      for (const plan of before.plans) if (!kept.has(plan.id)) lines.push(`${service.name}: حذف عرض ${plan.label}`);
      if (lines.length === count) lines.push(`${service.name}: تعديل في بيانات الخدمة`);
    }
    for (const [id, service] of old) if (!now.has(id)) lines.push(`حذف خدمة: ${service.name}`);
    const kept = list => list.filter(s => old.has(s.id) && now.has(s.id)).map(s => s.id);
    if (!eq(kept(base.services), kept(draft.services))) lines.push('ترتيب الخدمات اتغير');
    if (!eq(base.categories, draft.categories)) lines.push('تعديل في الأقسام');
    if (!eq(base.paymentMethods, draft.paymentMethods)) lines.push('تعديل في طرق الدفع');
    if (!eq(base.featuredCard, draft.featuredCard)) lines.push('تعديل في البطاقة المميزة');
    if (!eq(base.settings?.content || {}, draft.settings?.content || {})) lines.push('تعديل في نصوص الموقع');
    const rest = settings => { const { content, ...other } = settings || {}; return other; };
    if (!eq(rest(base.settings), rest(draft.settings))) lines.push('تعديل في إعدادات المتجر');
    return lines;
  }

  root.MoxDraft = { merge, changes };
})(typeof window !== 'undefined' ? window : globalThis);
