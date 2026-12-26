/* TikTok's in-app browser cannot open WhatsApp, so there the button explains how to leave it. */
'use strict';
if (/musical_ly|BytedanceWebview|ByteLocale|trill_|TikTok/i.test(navigator.userAgent)) {
  const sheet = document.getElementById('sheet');
  const copy = document.getElementById('copy');
  document.querySelector('.tiktok').hidden = true;
  document.getElementById('wa').addEventListener('click', event => {
    event.preventDefault();
    sheet.hidden = false;
  });
  document.getElementById('close').addEventListener('click', () => { sheet.hidden = true; });
  copy.addEventListener('click', () => {
    const field = document.createElement('textarea');
    field.value = '01553881311';
    field.readOnly = true;
    document.body.append(field);
    field.select();
    field.setSelectionRange(0, 11);
    const done = document.execCommand('copy');
    field.remove();
    if (done) copy.textContent = 'تم نسخ الرقم ✓';
  });
}
