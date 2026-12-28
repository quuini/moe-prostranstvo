// Offer a retry if the app cannot finish loading.
(() => {
  // Capture the browser's install offer before the application finishes loading.
  window.spaceInstallOffer = null;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    window.spaceInstallOffer = event;
    window.dispatchEvent(new Event('space-install-ready'));
  });
  let failure = '';
  function show(message) {
    if (window.spaceAppStarted || !document.body || document.getElementById('startup-help')) return;
    const panel = document.createElement('section');
    panel.id = 'startup-help';
    panel.style.cssText = 'position:fixed;inset:auto 16px 16px auto;z-index:20000;max-width:380px;padding:18px;border:1px solid #c8cdb7;border-radius:12px;background:#fffaf0;color:#35452f;box-shadow:0 6px 24px #0003;font:14px system-ui';
    const text = document.createElement('p');
    text.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Повторить загрузку';
    retry.style.cssText = 'margin-top:10px;padding:8px 12px;border:1px solid #aeb995;border-radius:7px;background:#e1e9ce;color:#35452f;cursor:pointer';
    retry.onclick = () => {
      const url = new URL(location.href);
      url.searchParams.set('reload', Date.now().toString());
      location.replace(url.href);
    };
    panel.append(text, retry);
    document.body.append(panel);
  }
  window.addEventListener('error', event => {
    if (event.target?.tagName === 'SCRIPT' || event.message) {
      failure = 'Не удалось загрузить часть приложения. Попробуй загрузить страницу ещё раз.';
      if (document.readyState !== 'loading') show(failure);
    }
  }, true);
  window.addEventListener('unhandledrejection', () => {
    failure = 'Не удалось завершить запуск приложения. Попробуй ещё раз.';
    show(failure);
  });
  window.addEventListener('DOMContentLoaded', () => { if (failure) show(failure); });
  setTimeout(() => {
    if (!window.spaceAppStarted && !document.querySelector('.cloud-login[open]')) {
      show(failure || 'Приложение загружается слишком долго. Можно повторить загрузку.');
    }
  }, 20000);
})();
