(() => {
  let promptEvent = null;
  const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function update() {
    const grid = document.querySelector('.settings-grid');
    if (!grid || grid.querySelector('[data-install-panel]')) return;
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.dataset.installPanel = '';
    panel.innerHTML = '<h2>Приложение на устройстве</h2><p class="profile-note" data-install-help></p><button class="secondary" data-install-button hidden>Установить приложение</button>';
    grid.prepend(panel);
    refresh(panel);
    if (typeof SpaceStorage !== 'undefined') {
      const recovery = document.createElement('button');
      recovery.className = 'secondary';
      recovery.textContent = 'Скачать последнюю резервную копию устройства';
      recovery.onclick = async () => {
        try {
          const entries = await SpaceStorage.getRecovery() || [];
          if (!entries.length) { helpError(panel, 'Резервных копий на этом устройстве пока нет.'); return; }
          download('moe-prostranstvo-recovery.json', JSON.stringify(entries[0].state, null, 2));
        } catch { helpError(panel, 'Не удалось прочитать резервную копию.'); }
      };
      panel.append(recovery);
    }
    if (typeof SpaceCloud !== 'undefined' && !SpaceCloud.demo) {
      const signOut = document.createElement('button');
      signOut.className = 'secondary';
      signOut.textContent = 'Выйти из аккаунта';
      signOut.onclick = () => SpaceCloud.signOut().catch(error => {
        helpError(panel, error.message);
      });
      panel.append(signOut);
    }
    panel.querySelector('button').onclick = async () => {
      if (!promptEvent) return;
      const event = promptEvent;
      promptEvent = null;
      await event.prompt();
      refresh(panel);
    };
  }
  function helpError(panel, message) {
    panel.querySelector('[data-install-help]').textContent = message || 'Не удалось выйти.';
  }
  function refresh(panel) {
    const help = panel.querySelector('[data-install-help]');
    const button = panel.querySelector('[data-install-button]');
    button.hidden = !promptEvent || installed();
    help.textContent = installed() ? 'Приложение уже установлено.' : !window.isSecureContext && location.protocol === 'http:' ?
      'Это пробный просмотр по Wi-Fi. Для установки и работы без сети нужен адрес HTTPS.' :
      'В меню браузера выбери «Установить приложение» или «На экран Домой». На iPhone открой сайт в Safari, нажми «Поделиться» и «На экран Домой».';
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    document.querySelectorAll('[data-install-panel]').forEach(refresh);
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    document.querySelectorAll('[data-install-panel]').forEach(refresh);
  });
  new MutationObserver(update).observe(document.getElementById('content'), { childList: true, subtree: true });
  update();
})();
