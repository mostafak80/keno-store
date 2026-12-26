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
