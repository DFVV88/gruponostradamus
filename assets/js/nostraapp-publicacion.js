(function () {
  'use strict';
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const android = !ios && /Android/i.test(ua);
  const webview = /;\s*wv\)|\bNostraAPP\//i.test(ua);
  const standalone = navigator.standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
  const device = ios ? 'ios' : android ? 'android' : 'desktop';
  document.documentElement.dataset.napDevice = device;
  if (standalone || webview) document.documentElement.dataset.napInstalled = 'true';

  document.querySelectorAll('[data-nap-inline]').forEach(function (link) {
    if (standalone || webview) { link.closest('.nap-inline').hidden = true; return; }
    const labels = link.querySelectorAll('span');
    if (android) {
      link.href = 'downloads/NostraAPP_v1.0.0.apk';
      link.setAttribute('download', '');
      if (labels[0]) labels[0].textContent = 'NostraAPP para Android';
      if (labels[1]) labels[1].textContent = 'Descargar APK ↓';
    } else if (ios) {
      link.href = 'nostraapp-ios.html#instalar';
      link.removeAttribute('download');
      if (labels[0]) labels[0].textContent = 'NostraAPP para iPhone';
      if (labels[1]) labels[1].textContent = 'Instalar desde Safari →';
    }
  });
  document.querySelectorAll('[data-nap-app-home]').forEach(function (link) { if (ios && standalone) link.hidden = false; });
  document.querySelectorAll('[data-nap-primary]').forEach(function (block) {
    if (device !== 'desktop') block.hidden = block.dataset.napPrimary !== device;
  });
  document.querySelectorAll('[data-nap-install-guide]').forEach(function (guide) {
    if (standalone) guide.hidden = true;
  });

  const promo = document.getElementById('nostraapp-promo');
  if (!promo || promo.dataset.enabled !== 'true' || standalone || webview ||
      (!ios && !android && /Mobile/i.test(ua))) return;
  const key = 'nostraapp-promo-dismissed-v2-' + device;
  const week = 7 * 24 * 60 * 60 * 1000;
  try {
    const until = Number(localStorage.getItem(key) || '0');
    if (Number.isFinite(until) && until > Date.now()) return;
  } catch (_) { /* Can still close in this page. */ }
  promo.classList.add('nap-on-' + device);
  const platform = promo.querySelector('[data-nap-platform]');
  if (platform) platform.textContent = ios ? 'iPhone' : android ? 'Android' : 'Android · iPhone';
  const close = promo.querySelector('.nap-close');
  if (close) close.addEventListener('click', function () {
    promo.hidden = true;
    try { localStorage.setItem(key, String(Date.now() + week)); } catch (_) {}
  });
  window.setTimeout(function () { promo.hidden = false; }, 1200);
})();
