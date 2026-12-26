/* Inside TikTok's in-app browser wa.me ends on a blank page, so open the WhatsApp app directly. */
'use strict';
if (/musical_ly|BytedanceWebview|ByteLocale|trill_|TikTok/i.test(navigator.userAgent)) {
  const wa = document.getElementById('wa');
  const url = new URL(wa.href);
  wa.href = 'whatsapp://send?phone=' + url.pathname.slice(1) + '&text=' + encodeURIComponent(url.searchParams.get('text'));
  document.getElementById('hint').hidden = false;
  document.querySelector('.tiktok').hidden = true;
}
