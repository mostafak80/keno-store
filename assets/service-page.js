/* Keeps a /services/<id>/ page in step with the published catalog: prices, the
   "starts from" line, and an "unavailable" notice when the service is off. */
(function () {
  'use strict';
  var article = document.querySelector('[data-service-id]');
  var box = document.getElementById('spPlans');
  var catalog = window.MOX_CATALOG;
  if (!article || !box || !catalog || !Array.isArray(catalog.services)) return;
  var service = catalog.services.find(function (s) { return s.id === article.dataset.serviceId; });
  var orderable = service && service.visible !== false && service.available !== false && service.status !== 'unavailable';
  var from = document.getElementById('spFrom');
  if (!orderable) {
    var off = document.createElement('p');
    off.className = 'sp-quote';
    off.textContent = 'الخدمة دي مش متاحة حاليًا. كلّمنا على واتساب ونبلغك أول ما ترجع.';
    box.replaceChildren(off);
    if (from) from.hidden = true;
    var picker = document.querySelector('.sp-pick-bar');
    if (picker) picker.hidden = true;
    document.querySelectorAll('.sp-order').forEach(function (a) { a.hidden = true; });
    return;
  }
  var plans = (service.plans || []).filter(function (p) { return p.available !== false && Number(p.price) > 0; });
  var money = function (n) { return Number(n).toLocaleString('en-US'); };
  if (from) {
    var counted = plans.filter(function (p) { return !p.excludeFromStartingPrice; });
    if (plans.length) from.querySelector('bdi').textContent = money(Math.min.apply(null, (counted.length ? counted : plans).map(function (p) { return Number(p.price); })));
    from.hidden = !plans.length;
  }
  if (!plans.length) {
    var quote = document.createElement('p');
    quote.className = 'sp-quote';
    quote.textContent = 'السعر حسب طلبك. ابعت التفاصيل على واتساب ونرد عليك بالسعر.';
    box.replaceChildren(quote);
    return;
  }
  var bar = document.querySelector('.sp-pick-bar');
  if (bar) {
    // Pages with a duration picker: fresh prices, and a WhatsApp message that follows the choice.
    var guide = window.MoxGuide;
    var legend = box.querySelector('legend');
    var checked = box.querySelector('input:checked');
    if (!guide) return;
    box.innerHTML = guide.plansHtml(service, checked && checked.value);
    if (legend) box.prepend(legend);
    var update = function () {
      var input = box.querySelector('input:checked');
      var plan = plans.find(function (p) { return input && p.id === input.value; });
      if (!plan) return;
      document.getElementById('spPickLabel').textContent = plan.label;
      document.getElementById('spPickPrice').textContent = money(plan.price);
      document.getElementById('spPickWa').href = guide.whatsappUrl(service, plan, catalog.settings);
      document.getElementById('spPickOrder').href = '/#service/' + encodeURIComponent(service.id) + '/' + encodeURIComponent(plan.id);
    };
    box.addEventListener('change', update);
    update();
    return;
  }
  var groups = [];
  plans.forEach(function (p) { var g = p.group || 'العروض المتاحة'; if (groups.indexOf(g) < 0) groups.push(g); });
  var fragment = document.createDocumentFragment();
  groups.forEach(function (group) {
    var h = document.createElement('h3');
    h.textContent = group;
    var ul = document.createElement('ul');
    ul.className = 'sp-plans';
    plans.filter(function (p) { return (p.group || 'العروض المتاحة') === group; }).forEach(function (p) {
      var li = document.createElement('li');
      var label = document.createElement('span');
      label.className = 'sp-plan-label';
      label.textContent = p.label;
      if (p.note) { var small = document.createElement('small'); small.textContent = p.note; label.appendChild(small); }
      var price = document.createElement('b');
      var bdi = document.createElement('bdi');
      bdi.textContent = money(p.price);
      price.append(bdi, ' ج.م');
      li.append(label, price);
      ul.appendChild(li);
    });
    fragment.append(h, ul);
  });
  box.replaceChildren(fragment);
})();
