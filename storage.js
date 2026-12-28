/* Local-first storage. A server copy is optional; every device keeps its own database. */
const SpaceStorage = (() => {
  const localOnly = location.protocol === 'file:' || document.documentElement.dataset.storage === 'local';
  const cloud = typeof SpaceCloud !== 'undefined' ? SpaceCloud : null;
  const DB_NAME = 'moe-prostranstvo-v1';
  let database;
  let writeQueue = Promise.resolve();
  let server = false;
  let revision = 0;
  let pending = false;
  let conflict = false;
  let state;
  let statusCallback = () => {};

  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(cloud ? DB_NAME + '-' + cloud.userId() : DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('space');
      request.onsuccess = () => { database = request.result; resolve(); };
      request.onerror = () => reject(request.error);
    });
  }

  function transaction(mode, action) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction('space', mode);
      const request = action(tx.objectStore('space'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error || request.error);
    });
  }

  async function localRead() { return transaction('readonly', store => store.get('main')); }
  async function localWrite(snapshot) { return transaction('readwrite', store => store.put(snapshot, 'main')); }
  async function getRecovery() { return transaction('readonly', store => store.get('recovery')); }
  async function backup(reason) {
    if (!state) return;
    const previous = await getRecovery() || [];
    const entry = { savedAt: new Date().toISOString(), revision, reason, state: structuredClone(state) };
    await transaction('readwrite', store => store.put([entry, ...previous].slice(0, 3), 'recovery'));
  }
  function hasRecords(value) {
    return !!value && ['records','folders','tags','templates','extraSections'].some(key => Array.isArray(value[key]) && value[key].length);
  }
  async function holdConflict() {
    conflict = true;
    pending = true;
    await localWrite({ state, revision, pending, conflict });
    status('Конфликт синхронизации — локальная копия сохранена');
  }

  function status(message) {
    statusCallback(cloud?.demo ? message.replace('на устройстве и сервере', 'в локальной проверке') : message);
  }

  async function remoteRead() {
    if (cloud) return cloud.read();
    const response = await fetch('/api/state', { cache: 'no-store' });
    if (!response.ok) throw new Error('Сервер недоступен');
    return response.json();
  }

  async function syncRemote() {
    if (localOnly || conflict || !pending) return;
    try {
      let result;
      if (cloud) result = await cloud.write(revision, state);
      else {
        const response = await fetch('/api/state', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, state })
        });
        if (response.status === 409) result = { conflict: true };
        else {
          if (!response.ok) throw new Error('Сохранение на сервере не удалось');
          result = await response.json();
        }
      }
      if (result.conflict) {
        conflict = true;
        await localWrite({ state, revision, pending, conflict });
        status('Конфликт синхронизации — локальная копия сохранена');
        return;
      }
      revision = result.revision;
      server = true;
      pending = false;
      await localWrite({ state, revision, pending, conflict });
      status('Сохранено на устройстве и сервере');
    } catch { status(cloud ? 'На устройстве сохранено · облачный обмен недоступен' : 'Сохранено на устройстве · офлайн'); }
  }

  async function init(defaultState, onStatus) {
    statusCallback = onStatus;
    if (cloud) await cloud.ready();
    await open();
    const local = await localRead();
    state = local?.state || defaultState;
    revision = local?.revision || 0;
    pending = !!local?.pending;
    conflict = !!local?.conflict;
    if (!localOnly) {
      try {
        const remote = await remoteRead();
        server = true;
        if (conflict || (local && pending && remote.revision !== revision) ||
            (local && remote.revision !== revision && hasRecords(state) && !hasRecords(remote.state))) {
          await holdConflict();
        } else if (pending) {
          await syncRemote();
        } else if (remote.state) {
          if (local && remote.revision !== revision) await backup('Перед получением облачной версии');
          state = remote.state;
          revision = remote.revision;
          status('Сохранено на устройстве и сервере');
        } else {
          pending = true;
          await syncRemote();
        }
      } catch { status(cloud ? 'На устройстве · облачная база недоступна' : 'Сохранение на устройстве · офлайн'); }
    } else { status('Сохранение на устройстве'); }
    await localWrite({ state, revision, pending, conflict });
    return state;
  }

  function save(nextState) {
    const snapshot = structuredClone(nextState);
    writeQueue = writeQueue.catch(() => {}).then(async () => {
      state = snapshot;
      pending = !localOnly;
      await localWrite({ state, revision, pending, conflict });
      status(conflict ? 'Конфликт — локальная копия сохранена' : 'Сохранено на устройстве');
      await syncRemote();
    });
    return writeQueue;
  }

  async function performSync(canApply = () => true) {
    if (localOnly || conflict) return state;
    if (pending) await syncRemote();
    else {
      try {
        const remote = await remoteRead();
        server = true;
        if (remote.revision !== revision && hasRecords(state) && !hasRecords(remote.state)) {
          await holdConflict();
          return state;
        }
        if (remote.state && remote.revision !== revision && canApply()) {
          const previous = { state, revision, pending, conflict };
          await backup('Перед получением облачной версии');
          if (!canApply()) return state;
          state = remote.state;
          revision = remote.revision;
          await localWrite({ state, revision, pending, conflict });
          if (!canApply()) {
            ({ state, revision, pending, conflict } = previous);
            await localWrite(previous);
          }
        }
        status('Сохранено на устройстве и сервере');
      } catch { status(cloud ? 'На устройстве · облачный обмен недоступен' : 'Сохранено на устройстве · офлайн'); }
    }
    return state;
  }
  function sync(canApply) {
    const operation = writeQueue.catch(() => {}).then(() => performSync(canApply));
    writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function getRemote() { return remoteRead(); }
  async function useRemote(expectedRevision) {
    await writeQueue;
    const remote = await remoteRead();
    if (expectedRevision !== undefined && remote.revision !== expectedRevision) throw new Error('Облачная версия изменилась. Открой окно конфликта заново.');
    if (!remote.state) throw new Error('В облаке пока нет копии. Локальные данные сохранены.');
    await backup('Перед выбором облачной версии');
    state = remote.state;
    revision = remote.revision;
    pending = false;
    conflict = false;
    await localWrite({ state, revision, pending, conflict });
    status('Сохранено на устройстве и сервере');
    return state;
  }
  async function useLocal(currentState, expectedRevision) {
    await writeQueue;
    if (currentState) state = structuredClone(currentState);
    await backup('Перед выбором версии устройства');
    pending = true;
    await localWrite({ state, revision, pending, conflict });
    const remote = await remoteRead();
    if (expectedRevision !== undefined && remote.revision !== expectedRevision) throw new Error('Облачная версия изменилась. Открой окно конфликта заново.');
    revision = remote.revision;
    conflict = false;
    pending = true;
    await syncRemote();
    if (pending || conflict) throw new Error('Облако не приняло копию. Локальные данные сохранены.');
  }

  return { init, save, sync, getRemote, useRemote, useLocal, getRecovery, info: () => ({ server, cloud: !!cloud, demo: !!cloud?.demo, localOnly, conflict, revision, pending }) };
})();
