(() => {
  let promptEvent = window.spaceInstallOffer || null;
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
      if (!promptEvent) {
        const dialog=document.createElement('dialog');
        const android=/Android/i.test(navigator.userAgent);
        const apple=/iPhone|iPad|iPod/i.test(navigator.userAgent);
        const instructions=android
          ? 'Открой сайт в Chrome или Samsung Internet. В меню браузера (⋮ или ☰) выбери «Установить приложение» или «Добавить на главный экран». Если сайт открыт внутри другого приложения, сначала открой его в браузере.'
          : apple ? 'Открой сайт в Safari, нажми «Поделиться» и выбери «На экран Домой».'
          : 'Открой меню Chrome или Edge и выбери установку приложения. Если такого пункта нет, открой сайт в Chrome или Edge.';
        const heading=document.createElement('h2');heading.textContent='Как установить';
        const text=document.createElement('p');text.textContent=instructions;
        const close=document.createElement('button');close.className='secondary';close.textContent='Понятно';
        close.onclick=()=>dialog.close();
        dialog.append(heading,text,close);document.body.append(dialog);
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
        return;
      }
      const event = promptEvent;
      promptEvent = null;
      window.spaceInstallOffer=null;
      try { await event.prompt(); await event.userChoice; }
      catch { helpError(panel,'Открой меню браузера и выбери добавление на главный экран.'); }
      refresh(panel);
    };
  }
  function helpError(panel, message) {
    panel.querySelector('[data-install-help]').textContent = message || 'Не удалось выйти.';
  }
  function refresh(panel) {
    const help = panel.querySelector('[data-install-help]');
    const button = panel.querySelector('[data-install-button]');
    button.hidden = installed();
    button.textContent = promptEvent ? 'Установить приложение' : 'Как добавить на телефон';
    help.textContent = installed() ? 'Приложение уже установлено.' : !window.isSecureContext && location.protocol === 'http:' ?
      'Это пробный просмотр по Wi-Fi. Для установки и работы без сети нужен адрес HTTPS.' :
      'В меню браузера выбери «Установить приложение» или «На экран Домой». На iPhone открой сайт в Safari, нажми «Поделиться» и «На экран Домой».';
  }
  window.addEventListener('space-install-ready', () => {
    promptEvent = window.spaceInstallOffer;
    document.querySelectorAll('[data-install-panel]').forEach(refresh);
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    document.querySelectorAll('[data-install-panel]').forEach(refresh);
  });
  new MutationObserver(update).observe(document.getElementById('content'), { childList: true, subtree: true });
  update();
})();
