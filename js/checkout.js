/* Service-specific fulfillment UI. No category-based credential inference. */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels = ['اختار العرض', 'اكتب بيانات الشحن', 'راجع وافتح واتساب'];
  let active, audio, onChange, allPlans = false, activeGroup = '';
  const PLANS_SHOWN = 9;
  const fallback = { title:'بيانات الحساب / الشحن', description:'وضّح المطلوب وسنتفق على التنفيذ عبر واتساب.', securityNote:'لا ترسل بيانات بطاقتك البنكية أو رموز التحقق.', fields:[], audio:[] };
  function config(service) { return service?.fulfillment || fallback; }
  function renderFields(container, service, values = {}, prefix = 'fulfill') {
    const f = config(service);
    container.innerHTML = (f.description ? `<p class="fulfillment-intro">${esc(f.description)}</p>` : '') + f.fields.map(field => {
      if (field.type === 'password') return `<div class="fulfillment-field"><strong>🔒 ${esc(field.label)}</strong><p>${esc(field.hint || 'تحتاج هذه الخدمة بيانات دخول. اتفق مع المتجر على طريقة التنفيذ وإرسالها في المحادثة؛ لا تُدخل كلمة المرور داخل الموقع.')}</p></div>`;
      const id = `${prefix}-${field.id}`, value = values[field.id] || '';
      const attrs = `id="${esc(id)}" data-fulfillment-field="${esc(field.id)}" data-kind="${esc(field.type)}" data-numeric-only="${field.numericOnly === true}" maxlength="${field.maxLength || (field.type === 'id' ? 64 : 800)}" inputmode="${esc(field.inputMode || (field.type === 'id' ? 'numeric' : 'text'))}" ${field.required ? 'required' : ''} placeholder="${esc(field.placeholder)}" aria-describedby="${esc(id)}-hint"`;
      return `<div class="fulfillment-field"><label for="${esc(id)}">${esc(field.label)} ${field.required ? '<span aria-label="مطلوب">*</span>' : '(اختياري)'}</label>
        ${field.type === 'textarea' ? `<textarea ${attrs} rows="3">${esc(value)}</textarea>` : `<input ${attrs} type="${['email','url','tel','password'].includes(field.type) ? field.type : 'text'}" value="${esc(value)}" dir="auto" autocomplete="${field.type === 'password' ? 'new-password' : 'off'}">`}
        <small id="${esc(id)}-hint">${esc(field.hint)}</small>
        ${field.helpImage ? `<details class="field-help"><summary>🖼 أجيبه منين؟</summary><img src="${esc(field.helpImage)}" alt="${esc(field.helpAlt || field.hint || field.label)}" loading="lazy"><p>${esc(field.helpAlt)}</p></details>` : ''}</div>`;
    }).join('') + `<p class="fulfillment-security">🔒 ${esc(f.securityNote)}</p>`;
  }
  function values(container, includeSecrets = true) {
    return Object.fromEntries([...container.querySelectorAll('[data-fulfillment-field]')].filter(el => includeSecrets || el.dataset.kind !== 'password').map(el => [el.dataset.fulfillmentField, el.value.trim()]));
  }
  function validate(container) {
    for (const el of container.querySelectorAll('[data-fulfillment-field]')) {
      if (el.dataset.kind === 'id' || el.dataset.numericOnly === 'true') {
        const previous = el.value;
        el.value = el.value.trim().replace(/[٠-٩۰-۹]/g,c => String(c.charCodeAt(0) >= 1776 ? c.charCodeAt(0)-1776 : c.charCodeAt(0)-1632));
        if (previous !== el.value) el.dispatchEvent(new Event('input', {bubbles:true}));
      }
      if (el.required && !el.value.trim()) el.setCustomValidity('اكتب البيانات المطلوبة.');
      else if (el.dataset.numericOnly === 'true' && el.value && !/^\d+$/.test(el.value)) el.setCustomValidity('اكتب أرقامًا فقط بدون مسافات.');
      else if (el.maxLength > 0 && el.value.length > el.maxLength) el.setCustomValidity('البيانات أطول من الحد المسموح.');
      else if (el.type === 'url' && el.value && !/^https?:\/\//i.test(el.value)) el.setCustomValidity('اكتب رابطًا يبدأ بـ https://');
      else el.setCustomValidity('');
      if (!el.reportValidity()) return false;
    }
    return true;
  }
  function format(service, data, mask = false) {
    return config(service).fields.filter(f => data?.[f.id]).map(f => `${f.label}: ${f.type === 'password' ? (mask ? '•••••• (تُرسل في المحادثة بعد الاتفاق)' : 'سيتم الاتفاق على إرسالها في المحادثة') : data[f.id]}`).join('\n');
  }
  function entries(service, data) {
    // Credentials are intentionally excluded from browser storage and WhatsApp URLs.
    return config(service).fields.filter(f => f.type !== 'password' && data?.[f.id]).map(f => ({id:f.id,label:f.label,value:data[f.id]}));
  }
  function stopAudio() { if (audio) { audio.pause(); audio = null; } }
  function audioButton(button, url) {
    button.hidden = !url;
    button.disabled = !url;
    button.title = url ? 'تشغيل تسجيل الخطوة' : 'لم يضف المتجر تسجيلًا لهذه الخطوة بعد';
    button.onclick = async () => {
      if (!url) return;
      stopAudio(); audio = new Audio(url);
      try { await audio.play(); } catch (_) { root.alert('تعذر تشغيل التسجيل. يمكنك متابعة النص أو طلب المساعدة على واتساب.'); }
    };
  }
  // The order sheet is one page: offer, details, payment and a live summary.
  const behavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  const planInputs = () => [...$('planGroups').querySelectorAll('input[name="customer-plan"]')];
  const chosenPlan = () => {
    const id = planInputs().find(input => input.checked && !input.disabled)?.value;
    return active?.plans.find(p => p.id === id && p.available) || null;
  };
  const isUnavailable = () => active?.available === false || active?.status === 'unavailable';
  // On-request services with their own required field do not need the general description box too.
  const needsQuote = service => !service.plans.length && !config(service).fields.some(f => f.required && f.type !== 'password');
  function jump(id) {
    const target = $(id);
    target.setAttribute('tabindex', '-1');
    target.scrollIntoView({ block: 'start', behavior: behavior() });
    target.focus({ preventScroll: true });
  }
  const planDone = () => active.plans.length ? Boolean(chosenPlan()) : !needsQuote(active) || Boolean($('quoteDetails').value.trim());
  const fieldsDone = () => [...$('fulfillmentFields').querySelectorAll('[data-fulfillment-field]')].every(el => !el.required || el.value.trim());
  /** Mirrors the current choices in the section marks, the summary and the order button. */
  function sync() {
    if (!active) return;
    const plan = planDone(), fields = fieldsDone();
    $('planSelectionSection').classList.toggle('is-done', plan);
    $('accountInfoSection').classList.toggle('is-done', fields);
    $('paymentSelectionSection').classList.toggle('is-done', plan && fields);
    $('dialogOrderFooter').dataset.ready = String(plan && fields);
    const review = format(active, values($('fulfillmentFields')), true);
    $('serviceReview').textContent = review;
    $('serviceReviewWrap').hidden = !review;
  }
  function track(step) { root.MoxCare?.event('checkout_step', active?.id || '', String(step)); }
  /** "OSN+ — شهر" / "OSN+ — سنة" become "شهر" / "سنة"; names that differ stay whole, in reading order. */
  function tabLabel(name, groups) {
    const parts = name.split(/\s+—\s+/), prefix = parts[0];
    const shared = parts.length > 1 && groups.every(g => g.split(/\s+—\s+/)[0] === prefix && g !== prefix);
    return (shared ? parts.slice(1) : parts).map(root.MoxOffers.textHtml).join(' — ');
  }
  function showGroup(name, select) {
    activeGroup = name;
    $('planTabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.planTab === name)));
    if (select && !planInputs().some(i => i.checked && i.closest('.plan-group').dataset.group === name)) {
      const first = planInputs().find(i => !i.disabled && i.closest('.plan-group').dataset.group === name);
      if (first) { first.checked = true; first.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    filterPlans();
  }
  function filterPlans() {
    const typed = $('planBudget').value.trim(), budget = typed ? Number(typed) : Infinity;
    const groups = [...$('planGroups').querySelectorAll('.plan-group')];
    const selected = chosenPlan();
    let count = 0, extra = 0;
    for (const group of groups) {
      const current = groups.length < 2 || group.dataset.group === activeGroup;
      const options = [...group.querySelectorAll('.plan-option')];
      options.forEach((el, index) => {
        const plan = active.plans.find(p => p.id === el.dataset.planId);
        const affordable = plan && plan.price <= budget;
        const collapsed = budget === Infinity && !allPlans && options.length > PLANS_SHOWN + 3 && index >= PLANS_SHOWN && plan?.id !== selected?.id;
        el.hidden = !affordable || collapsed;
        if (current && affordable) { count++; if (collapsed) extra++; }
      });
      group.hidden = !current || !options.some(el => !el.hidden);
    }
    const settings = root.MoxCheckout.settings;
    $('allPlans').hidden = !extra && !(allPlans && budget === Infinity && count > PLANS_SHOWN + 3);
    $('allPlans').textContent = allPlans ? 'عرض أقل' : `${settings?.content?.['dlg-all-plans-0'] || 'كل العروض'} (${count})`;
    $('allPlans').setAttribute('aria-expanded', String(allPlans));
    $('planSavingNote').hidden = !$('planGroups').querySelector('.plan-group:not([hidden]) .plan-option:not([hidden]) [data-save-pct]');
    $('planFilterStatus').textContent = budget === Infinity ? '' : !count ? 'مفيش عروض بالمبلغ ده هنا. جرّب مبلغ أكبر أو قسم تاني.'
      : selected && selected.price > budget ? `${count} عرض في حدود ميزانيتك. العرض المختار حاليًا أعلى منها.` : `${count} عرض في حدود ميزانيتك.`;
    sync();
  }
  function open(service, settings, callback) {
    active = service; root.MoxCheckout.settings = settings; onChange = callback;
    const f = config(service);
    $('accountStepTitle').textContent = f.title;
    renderFields($('fulfillmentFields'), service);
    $('quoteFields').hidden = !needsQuote(service);
    $('serviceTrust').querySelector('[data-priced-only]').hidden = !service.plans.length;
    $('planTools').hidden = service.plans.length <= 6;
    $('planBudget').value = ''; allPlans = false;
    const groups = [...new Set(service.plans.map(root.MoxOffers.groupOf))];
    const selectedGroup = planInputs().find(i => i.checked)?.closest('.plan-group').dataset.group || groups[0] || '';
    $('planTabs').hidden = groups.length < 2;
    $('planTabs').innerHTML = groups.length < 2 ? '' : groups.map(g => `<button type="button" data-plan-tab="${esc(g)}">${tabLabel(g, groups)}</button>`).join('');
    showGroup(selectedGroup, false);
    const unavailable = isUnavailable();
    $('orderButton').disabled = unavailable; $('addToCartBtn').hidden = unavailable;
    $('serviceDialog').querySelectorAll('[data-step-audio]').forEach(button => {
      const i = Number(button.dataset.stepAudio);
      audioButton(button, f.audio?.[i] || settings?.stepAudio?.[i]);
    });
    let started = false;
    $('fulfillmentFields').oninput = event => {
      event.target.setCustomValidity?.('');
      if (!started) { started = true; track(2); root.MoxAnalytics?.beginCheckout(active); }
      onChange?.(); sync();
    };
    $('quoteDetails').oninput = sync;
    $('planTabs').onclick = event => { const tab = event.target.closest('[data-plan-tab]'); if (tab) { allPlans = false; showGroup(tab.dataset.planTab, true); } };
    $('allPlans').onclick = () => { allPlans = !allPlans; filterPlans(); };
    $('planBudget').oninput = filterPlans;
    $('planGroups').onchange = filterPlans;
    $('serviceDialog').addEventListener('close', stopAudio, {once:true});
    track(1);
  }
  /** True when the order can be sent; otherwise takes the customer to the first missing part. */
  function ready() {
    if (!active || isUnavailable()) return false;
    if (!planDone()) { if (active.plans.length) jump('planSelectionSection'); else { $('quoteDetails').scrollIntoView({ block: 'center', behavior: behavior() }); $('quoteDetails').focus({ preventScroll: true }); } return false; }
    const missing = [...$('fulfillmentFields').querySelectorAll('[data-fulfillment-field]')].find(el => el.required && !el.value.trim());
    if (missing) missing.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (!validate($('fulfillmentFields'))) return false;
    sync(); track(3);
    return true;
  }

  // The same editor drives both newly created and existing services.
  function fieldRow(field = {}) {
    const el = document.createElement('fieldset'); el.className = 'fulfillment-editor-row';
    const text = (name,label,value) => `<label>${label}<input data-prop="${name}" value="${esc(value)}" maxlength="${name === 'helpImage' ? 160000 : 500}"></label>`;
    el.innerHTML = `<legend>خانة بيانات</legend><div class="form-grid">${text('id','معرّف ثابت بالإنجليزية',field.id || 'field-'+Math.random().toString(36).slice(2,8))}${text('label','الاسم الظاهر للعميل',field.label || '')}
      <label>نوع البيانات<select data-prop="type">${Object.entries({text:'نص',id:'رقم لاعب / ID',email:'بريد إلكتروني',url:'رابط',tel:'هاتف',textarea:'تفاصيل متعددة الأسطر',password:'كلمة مرور — يتم الاتفاق عليها في المحادثة'}).map(([v,l])=>`<option value="${v}" ${field.type===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label><input type="checkbox" data-prop="required" ${field.required?'checked':''}> خانة مطلوبة</label>
      <label>لوحة المفاتيح<select data-prop="inputMode">${['text','numeric','tel','email','url'].map(v=>`<option value="${v}" ${(field.inputMode || (field.type==='id'?'numeric':'text'))===v?'selected':''}>${({text:'نص',numeric:'أرقام',tel:'هاتف',email:'بريد',url:'رابط'})[v]}</option>`).join('')}</select></label>
      <label>أقصى عدد حروف<input type="number" data-prop="maxLength" min="1" max="800" value="${field.maxLength || (field.type==='id'?64:800)}"></label>
      <label><input type="checkbox" data-prop="numericOnly" ${field.numericOnly?'checked':''}> السماح بالأرقام فقط</label>
      ${text('placeholder','مثال داخل الخانة',field.placeholder)}${text('hint','شرح تحت الخانة',field.hint)}${text('helpImage','رابط صورة الشرح',field.helpImage)}${text('helpAlt','وصف الصورة والمثال للقارئ',field.helpAlt)}
      <label>رفع صورة شرح (حتى 100 كيلوبايت)<input type="file" accept="image/png,image/jpeg,image/webp" data-upload="image"></label></div>
      <button type="button" data-remove-field class="button button-outline small">حذف الخانة</button>`;
    el.querySelector('[data-remove-field]').onclick = () => { el.remove(); $('serviceForm').dispatchEvent(new Event('input',{bubbles:true})); };
    el.querySelector('[data-upload]').onchange = async event => {
      try { el.querySelector('[data-prop="helpImage"]').value = await readMedia(event.target.files[0], 'image'); $('serviceForm').dispatchEvent(new Event('input',{bubbles:true})); }
      catch(error) { root.alert(error.message); }
    };
    return el;
  }
  async function readMedia(file, kind) {
    if (!file) return '';
    const types = kind === 'image' ? ['image/png','image/jpeg','image/webp'] : ['audio/mpeg','audio/mp3','audio/wav','audio/ogg','audio/webm'];
    if (!types.includes(file.type) || file.size > 100000) throw new Error('اختر ملفًا مدعومًا حجمه حتى 100 كيلوبايت، أو استخدم رابط HTTPS لملف أكبر.');
    return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('تعذر قراءة الملف'));reader.readAsDataURL(file);});
  }
  function mediaEditor(container, audioValues = []) {
    container.innerHTML = labels.map((l,i)=>`<label>تسجيل مصري: ${l}<input data-audio-index="${i}" value="${esc(audioValues[i] || '')}" placeholder="رابط HTTPS أو ارفع تسجيلًا قصيرًا"><input type="file" data-audio-upload="${i}" accept="audio/mpeg,audio/wav,audio/ogg,audio/webm"><audio controls preload="none" ${audioValues[i] ? `src="${esc(audioValues[i])}"` : ''}></audio></label>`).join('');
    container.querySelectorAll('[data-audio-upload]').forEach(el=>{el.onchange=async()=>{try{const input=container.querySelector(`[data-audio-index="${el.dataset.audioUpload}"]`); input.value=await readMedia(el.files[0],'audio');input.dispatchEvent(new Event('input',{bubbles:true}));}catch(e){root.alert(e.message);}};});
    container.querySelectorAll('[data-audio-index]').forEach(el=>{el.oninput=()=>{el.parentElement.querySelector('audio').src=el.value;};});
  }
  function loadEditor(service) {
    const f = config(service);
    $('fulfillmentTitle').value = f.title; $('fulfillmentDescription').value = f.description; $('fulfillmentSecurity').value = f.securityNote;
    $('fulfillmentEditorFields').replaceChildren(...f.fields.map(fieldRow));
    $('addFulfillmentField').onclick = () => { $('fulfillmentEditorFields').append(fieldRow()); $('serviceForm').dispatchEvent(new Event('input',{bubbles:true})); };
    $('featuredPlanChoices').innerHTML = service.plans.map(p=>`<label><input type="checkbox" value="${esc(p.id)}" ${(f.featuredPlanIds||[]).includes(p.id)?'checked':''}>${esc(p.label)} — ${p.price} جنيه</label>`).join('');
    mediaEditor($('serviceAudioEditor'),f.audio);
  }
  function readEditor() {
    return {title:$('fulfillmentTitle').value,description:$('fulfillmentDescription').value,securityNote:$('fulfillmentSecurity').value,
      fields:[...$('fulfillmentEditorFields').children].map(el=>Object.fromEntries([...el.querySelectorAll('[data-prop]')].map(input=>[input.dataset.prop,input.type==='checkbox'?input.checked:input.value.trim()]))),
      featuredPlanIds:[...$('featuredPlanChoices').querySelectorAll('input:checked')].map(el=>el.value),
      audio:[...$('serviceAudioEditor').querySelectorAll('[data-audio-index]')].map(el=>el.value.trim())};
  }
  root.MoxCheckout = {config,renderFields,values,validate,format,entries,open,ready,loadEditor,readEditor,mediaEditor,readMedia,audioButton,stopAudio,filterPlans,sync,get active(){return active;}};
})(window);
