// Opened by js/firebase.js when the browser refuses the Google pop-up. The store page takes it from here.
(function () {
  'use strict';
  try {
    window.opener.moxAuthWindow(window);
  } catch (_) {
    document.getElementById('authWindowText').textContent = 'اقفل التبويب ده وسجّل الدخول من صفحة المتجر.';
  }
})();
