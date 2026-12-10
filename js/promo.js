/**
 * MOX STORE — discount codes.
 * The owner adds codes in the admin settings (settings.promoCodes). A customer types a code
 * at the review step or in the cart; the discount shows on the total, in the WhatsApp
 * message and in the saved order notes. The owner still confirms the final price on WhatsApp.
 */
(function (root) {
  'use strict';
  const KEY = 'mox_promo_code';
  const CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,19}$/;
  const normalizeCode = value => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  // Expiry dates are Cairo calendar days.
  const today = () => {
    try { return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }); }
    catch (_) { return new Date().toISOString().slice(0, 10); }
  };

  /** Validates and cleans the owner's list. Throws a readable error for a bad row. */
  function normalizeList(list) {
    if (list == null) return [];
    if (!Array.isArray(list)) throw new Error('أكواد الخصم يجب أن تكون قائمة.');
    if (list.length > 30) throw new Error('الحد الأقصى 30 كود خصم.');
    const seen = new Set();
    return list.map(raw => {
      const code = normalizeCode(raw?.code);
      if (!CODE_RE.test(code)) throw new Error(`كود الخصم «${String(raw?.code || '').slice(0, 20)}» لازم يكون من 3 لـ 20 حرف إنجليزي أو رقم.`);
      if (seen.has(code)) throw new Error(`كود الخصم ${code} متكرر.`);
      seen.add(code);
      const type = raw?.type === 'amount' ? 'amount' : 'percent';
      const value = Number(raw?.value);
      if (!Number.isFinite(value) || value <= 0 || (type === 'percent' && value > 90) || (type === 'amount' && value > 100000)) {
        throw new Error(`قيمة خصم الكود ${code} غير صحيحة${type === 'percent' ? ' (من 1% لـ 90%)' : ''}.`);
      }
      const minTotal = Math.max(0, Math.round(Number(raw?.minTotal) || 0));
      const expires = /^\d{4}-\d{2}-\d{2}$/.test(raw?.expires || '') ? raw.expires : '';
      return { code, type, value: Math.round(value * 100) / 100, minTotal, expires, active: raw?.active !== false };
    });
  }

  /** Finds a usable code. Returns { promo } or { error } with a customer-facing reason. */
  function find(settings, input, total) {
    const code = normalizeCode(input);
    if (!code) return { error: 'اكتب كود الخصم الأول.' };
    const promo = (settings?.promoCodes || []).find(p => p.code === code);
    if (!promo || !promo.active) return { error: 'الكود ده مش صحيح أو مش متاح.' };
    if (promo.expires && promo.expires < today()) return { error: 'الكود ده انتهى.' };
    if (promo.minTotal && Number(total) < promo.minTotal) return { error: `الكود ده يشتغل على طلب من ${promo.minTotal.toLocaleString('en-US')} ج.م أو أكتر.` };
    return { promo };
  }

  /** Discount in EGP for a total, never more than the total. */
  function discountFor(promo, total) {
    const base = Math.max(0, Number(total) || 0);
    if (!promo || !base) return 0;
    const raw = promo.type === 'amount' ? promo.value : base * promo.value / 100;
    return Math.min(base, Math.round(raw));
  }

  const label = promo => promo.type === 'amount' ? `${promo.value.toLocaleString('en-US')} ج.م` : `${promo.value}%`;

  /** One line for the WhatsApp message and the order notes. */
  function describe(promo, discount) {
    return `كود الخصم: ${promo.code} (خصم ${label(promo)} = ${discount.toLocaleString('en-US')} ج.م)`;
  }

  const saved = () => { try { return sessionStorage.getItem(KEY) || ''; } catch (_) { return ''; } };
  const remember = code => { try { code ? sessionStorage.setItem(KEY, code) : sessionStorage.removeItem(KEY); } catch (_) {} };

  /** Current code still valid for this total, or null. */
  function current(settings, total) {
    const code = saved();
    if (!code) return null;
    const result = find(settings, code, total);
    return result.promo || null;
  }

  /**
   * Wires one code box. `box` holds an input[data-promo-input], a button[data-promo-apply]
   * and a [data-promo-status] line. getTotal() returns the order total before the discount.
   */
  function mount(box, getSettings, getTotal, onChange) {
    if (!box || box.dataset.promoReady) return;
    box.dataset.promoReady = '1';
    const input = box.querySelector('[data-promo-input]');
    const status = box.querySelector('[data-promo-status]');
    const apply = () => {
      const value = normalizeCode(input.value);
      if (!value) { remember(''); status.textContent = ''; status.dataset.state = ''; onChange?.(); return; }
      const result = find(getSettings(), value, getTotal());
      if (result.error) { remember(''); status.textContent = result.error; status.dataset.state = 'error'; onChange?.(); return; }
      remember(result.promo.code);
      input.value = result.promo.code;
      status.textContent = `تم تطبيق الكود: خصم ${label(result.promo)}`;
      status.dataset.state = 'ok';
      onChange?.();
    };
    box.querySelector('[data-promo-apply]')?.addEventListener('click', apply);
    input?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } });
    const code = saved();
    if (code && input) input.value = code;
  }

  /** Shows the code box only when the owner has active codes. */
  function refresh(box, settings, total) {
    if (!box) return null;
    const hasCodes = (settings?.promoCodes || []).some(p => p.active);
    box.hidden = !hasCodes;
    if (!hasCodes) return null;
    const promo = current(settings, total);
    const status = box.querySelector('[data-promo-status]');
    if (!saved() && status?.dataset.state === 'ok') {
      // The code was used on a sent order; start the next order clean.
      status.textContent = ''; status.dataset.state = '';
      const input = box.querySelector('[data-promo-input]');
      if (input) input.value = '';
    } else if (saved() && !promo && status && status.dataset.state === 'ok') {
      status.textContent = 'الكود مش متاح على الإجمالي الحالي.';
      status.dataset.state = 'error';
    }
    return promo;
  }

  root.MoxPromo = { normalizeList, find, discountFor, describe, label, current, mount, refresh, clear: () => remember(''), normalizeCode };
})(typeof window !== 'undefined' ? window : this);
