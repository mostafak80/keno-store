/** Service guides: duration comparison, feature list, activation steps, questions and the WhatsApp
 * message for services that carry a `guide` in the catalog. Prices always come from the plans.
 * Pure functions shared by the store, the /services/ pages and their builder; tested by tests/service-guide.test.cjs.
 */
(function (root) {
  'use strict';
  const offers = root.MoxOffers || (typeof require === 'function' ? require('./offers.js') : null);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const usable = plan => plan.available !== false && Number(plan.price) > 0;
  /** Latin names stay in one piece inside Arabic lines. */
  const text = value => esc(value).replace(/&(?:amp|lt|gt|quot|#39);|\d*[A-Za-z][A-Za-z0-9+]*(?:[ .][A-Za-z0-9+]+)*/g, run => run[0] === '&' ? run : `<bdi>${run}</bdi>`);

  /** Average price of one month (unrounded), or 0 when the plan is not a duration. */
  function perMonth(plan) {
    const count = offers.months(plan.label);
    return count ? Number(plan.price) / count : 0;
  }
  /** The plan with the lowest unrounded monthly average, or null when there is nothing to compare. */
  function bestPlan(plans) {
    const list = (plans || []).filter(usable);
    if (list.length < 2 || !list.every(perMonth)) return null;
    const best = list.reduce((a, b) => perMonth(b) < perMonth(a) ? b : a);
    return list.some(plan => perMonth(plan) > perMonth(best)) ? best : null;
  }
  /** "نحو 204.17 ج.م في الشهر"; "نحو" only when the shown number is rounded. */
  function averageText(plan) {
    const value = perMonth(plan);
    if (!value) return '';
    const rounded = Math.round(value * 100) / 100;
    return `${Math.abs(rounded - value) > 1e-9 ? 'نحو ' : ''}${money(rounded)} ج.م في الشهر`;
  }

  /** WhatsApp message for the chosen duration; nothing in it is fixed text except the greeting. */
  function message(service, plan, storeName) {
    return [
      `أهلًا ${storeName || 'MOX STORE'}،`,
      `عايز أطلب ${service.name}`,
      ...(plan ? [`المدة: ${plan.label}`, `السعر الإجمالي: ${money(plan.price)} جنيه`] : []),
      service.guide?.askFirst || 'ممكن أعرف خطوات التفعيل والدفع؟'
    ].join('\n').normalize('NFC');
  }
  function whatsappUrl(service, plan, settings) {
    const number = String(settings?.whatsapp || '').replace(/\D/g, '');
    return number ? `https://wa.me/${number}?text=${encodeURIComponent(message(service, plan, settings?.storeName))}` : '';
  }

  /** Selectable duration cards for the service page. */
  function plansHtml(service, selectedId) {
    const plans = (service.plans || []).filter(usable), best = bestPlan(plans);
    const chosen = plans.find(plan => plan.id === selectedId) || plans[0];
    return plans.map(plan => `
          <label class="sp-choice${plan === best ? ' is-best' : ''}">
            <input type="radio" name="sp-plan" value="${esc(plan.id)}"${plan === chosen ? ' checked' : ''}>
            ${plan === best ? '<span class="sp-best">الأكثر توفيرًا</span>' : ''}
            <span class="sp-choice-label">${esc(plan.label)}</span>
            <span class="sp-choice-price"><b><bdi>${money(plan.price)}</bdi></b> جنيه</span>
            <span class="sp-choice-average">${averageText(plan)}</span>
          </label>`).join('');
  }

  const listHtml = (items, icon) => items.map(item => `<li>${icon(item.icon)}<div><b>${text(item.title)}</b>${item.text ? `<span>${text(item.text)}</span>` : ''}</div></li>`).join('');
  /** The guide's blocks as { id, title, icon, html }, so the page and the order sheet show the same content. */
  function sections(guide, icon) {
    if (!guide) return [];
    return [
      { id: 'features', title: 'المميزات', icon: 'sparkles', html: guide.features?.length ? `<ul class="guide-features">${listHtml(guide.features, icon)}</ul>` : '' },
      { id: 'activation', title: 'طريقة التفعيل', icon: 'badge-check', html: guide.steps?.length ? `<ol class="guide-steps">${guide.steps.map(step => `<li>${text(step)}</li>`).join('')}</ol>` : '' },
      { id: 'notices', title: 'مهم تعرفه قبل الطلب', icon: 'info', html: guide.notices?.length ? `<ul class="guide-notices">${listHtml(guide.notices, icon)}</ul>` : '' },
      { id: 'faq', title: 'أسئلة شائعة', icon: 'messages-square', html: guide.faq?.length ? `<div class="guide-faq">${guide.faq.map(item => `<details><summary><span>${text(item.q)}</span></summary><p>${text(item.a)}</p></details>`).join('')}</div>` : '' }
    ].filter(section => section.html);
  }

  const api = { perMonth, bestPlan, averageText, message, whatsappUrl, plansHtml, sections, text, money };
  root.MoxGuide = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
