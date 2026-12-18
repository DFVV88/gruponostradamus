(function () {
  'use strict';
  const promo = document.getElementById('nostraapp-promo');
  if (!promo || promo.dataset.enabled !== 'true') return;
  const ua = navigator.userAgent || '';
  const android = /Android/i.test(ua);
  const ios = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const webview = /;\s*wv\)|\bNostraAPP\//i.test(ua);
  if (ios || webview || (!android && /Mobile/i.test(ua))) return;
  const key = 'nostraapp-promo-dismissed-v1';
  const week = 7 * 24 * 60 * 60 * 1000;
  try {
    const until = Number(localStorage.getItem(key) || '0');
    if (Number.isFinite(until) && until > Date.now()) return;
  } catch (_) { /* Still allow closing in this page. */ }
  if (android) promo.classList.add('nap-on-android');
  const close = promo.querySelector('.nap-close');
  close.addEventListener('click', function () {
    promo.hidden = true;
    try { localStorage.setItem(key, String(Date.now() + week)); } catch (_) {}
  });
  // Do not move focus or block navigation; link always remains in the page.
  window.setTimeout(function () { promo.hidden = false; }, 1200);
})();
