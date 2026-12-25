/**
 * MOX STORE — design controls for every screen size.
 * Only settings that change the current store design are offered here; each one shows at once
 * on this device and reaches customers with «حفظ ونشر». Phone-only controls: js/mobile-design-admin.js.
 */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const RANGES = [
    ['designFontScale', 'designFontScaleVal', 'fontScale'],
    ['designLineH', 'designLineHVal', 'lineHeight'],
    ['designContainer', 'designContainerVal', 'containerWidth'],
    ['designSectionPad', 'designSectionPadVal', 'sectionPaddingV'],
    ['designBtnH', 'designBtnHVal', 'buttonHeight'],
    ['designBtnR', 'designBtnRVal', 'buttonRadius'],
  ];

  const apply = partial => root.MoxDesign.apply({ ...root.MoxDesign.current(), ...partial });

  function sync() {
    const settings = root.MoxDesign.current();
    for (const [input, value, key] of RANGES) {
      $(input).value = settings[key];
      $(value).textContent = settings[key];
    }
    $('designHeadingWeight').value = String(settings.headingWeight);
    $('designAnimEnabled').checked = settings.animationsEnabled !== false;
  }

  function status(text, failed = false) {
    const el = $('designSaveMsg');
    el.hidden = false; el.textContent = text; el.classList.toggle('is-error', failed);
  }

  async function publish(settings) {
    const button = $('designSaveBtn');
    button.disabled = true; status('جاري الحفظ…');
    try {
      const ok = await root.MoxDesign.save(settings);
      status(ok ? 'التصميم اتنشر وظهر للعملاء.' : 'التصميم اتحفظ على جهازك بس. راجع الإنترنت وحاول تاني.', !ok);
    } catch (_) {
      status('التصميم ما اتحفظش. راجع الإنترنت وحاول تاني.', true);
    } finally { button.disabled = false; }
  }

  root.initDesignAdminPanel = function () {
    const panel = $('adminDesign');
    if (!panel || !root.MoxDesign) return;
    sync();
    if (panel.dataset.ready) return; // Opening the admin again must not double every click.
    panel.dataset.ready = '1';
    for (const [input, value, key] of RANGES) {
      $(input).addEventListener('input', event => { $(value).textContent = event.target.value; apply({ [key]: Number(event.target.value) }); });
    }
    $('designHeadingWeight').addEventListener('change', event => apply({ headingWeight: Number(event.target.value) }));
    $('designAnimEnabled').addEventListener('change', event => apply({ animationsEnabled: event.target.checked }));
    $('designSaveBtn').addEventListener('click', () => publish(root.MoxDesign.current()));
    $('designResetBtn').addEventListener('click', async () => {
      if (!await root.confirmAdminAction('ترجّع التصميم الأصلي؟', 'كل إعدادات التصميم هترجع زي ما كانت، وهتتنشر للعملاء على طول.', 'رجّع الأصلي')) return;
      root.MoxDesign.apply({ ...root.MoxDesign.DEFAULTS });
      sync();
      await publish(root.MoxDesign.current());
    });
  };
})(typeof window !== 'undefined' ? window : this);
