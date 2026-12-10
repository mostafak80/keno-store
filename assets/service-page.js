/* Refreshes the price list on a /services/<id>/ page from the published catalog,
   so the page stays right after the owner publishes new prices. */
(function () {
  'use strict';
  var article = document.querySelector('[data-service-id]');
  var box = document.getElementById('spPlans');
  var catalog = window.MOX_CATALOG;
  if (!article || !box || !catalog || !Array.isArray(catalog.services)) return;
  var service = catalog.services.find(function (s) { return s.id === article.dataset.serviceId; });
  if (!service) return;
  var plans = (service.plans || []).filter(function (p) { return p.available !== false && Number(p.price) > 0; });
  if (!plans.length) return;
  var money = function (n) { return Number(n).toLocaleString('en-US'); };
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
