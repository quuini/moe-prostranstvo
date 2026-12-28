/* Local-first storage. A server copy is optional; every device keeps its own database. */
const SpaceStorage = (() => {
  const localOnly = location.protocol === 'file:' || document.documentElement.dataset.storage === 'local';
  const cloud = typeof SpaceCloud !== 'undefined' ? SpaceCloud : null;
  const DB_NAME = 'moe-prostranstvo-v1';
  let database;
  let writeQueue = Promise.resolve();
  let server = false;
  let lastError = '';
  let retryAfter = 0;
  let revision = 0;
  let pending = false;
  let conflict = false;
  let generation = 0;
  let state;
  let base;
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
  // Merge independent edits against the last cloud copy. Conflicting edits
  // remain available for the user to resolve.
  function mergeCopies(original, local, remote) {
    if (!original || !local || !remote) return null;
    const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    const merged = {};
    for (const key of new Set([...Object.keys(original), ...Object.keys(local), ...Object.keys(remote)])) {
      const before=original[key], mine=local[key], theirs=remote[key];
      if (equal(mine,theirs) || equal(theirs,before)) merged[key]=mine;
      else if (equal(mine,before)) merged[key]=theirs;
      else if ([before,mine,theirs].every(Array.isArray) &&
          [...before,...mine,...theirs].every(item=>item && typeof item.id==='string')) {
        const maps=[before,mine,theirs].map(items=>new Map(items.map(item=>[item.id,item])));
        const items=[];
        for (const id of new Set([...maps[1].keys(),...maps[2].keys(),...maps[0].keys()])) {
          const [old,ours,other]=maps.map(map=>map.get(id));
          if (equal(ours,other) || equal(other,old)) { if(ours!==undefined)items.push(ours); }
          else if(equal(ours,old)) { if(other!==undefined)items.push(other); }
          else return null;
        }
        merged[key]=items;
      } else return null;
    }
    return merged;
  }
  function persist() { return localWrite({ state, revision, pending, conflict, base }); }
  async function holdConflict() {
    conflict = true;
    pending = true;
    await localWrite({ state, revision, pending, conflict });
    status('Конфликт синхронизации — локальная копия сохранена');
  }

  function status(message) {
    statusCallback(cloud?.demo ? message.replace('на устройстве и сервере', 'в локальной проверке') : message);
  }
  async function withDeadline(operation) {
    let timer;
    try {
      return await Promise.race([
        operation,
        new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Object.assign(new Error('Облако долго не отвечает. Данные на устройстве сохранены.'),{syncTimeout:true})),75000);
        })
      ]);
    } catch(error) {
      if(error.syncTimeout && cloud?.connectionMessage) throw new Error(await cloud.connectionMessage());
      throw error;
    } finally { clearTimeout(timer); }
  }

  async function remoteRead() {
    if (cloud) return withDeadline(cloud.read());
    const response = await fetch('/api/state', { cache: 'no-store' });
    if (!response.ok) throw new Error('Сервер недоступен');
    return response.json();
  }
  async function remoteRevision() {
    if(cloud?.readRevision) return withDeadline(cloud.readRevision());
    return null;
  }
  async function initialRemoteRead() {
    let timer;
    try {
      return await Promise.race([
        remoteRead(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Облако отвечает долго')), 5000); })
      ]);
    } finally { clearTimeout(timer); }
  }

  async function cloudOrServerWrite(revision, sentState) {
      let result;
      if (cloud) result = await withDeadline(cloud.write(revision, sentState));
      else {
        const response = await fetch('/api/state', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision, state: sentState })
        });
        if (response.status === 409) result = { conflict: true };
        else {
          if (!response.ok) throw new Error('Сохранение на сервере не удалось');
          result = await response.json();
        }
      }
      return result;
  }
  async function syncRemote() {
    if (localOnly || conflict || !pending) return;
    const sentGeneration = generation;
    const sentState = state;
    try {
      const result = await cloudOrServerWrite(revision, sentState);
      if (result.conflict) {
        const remote = await remoteRead();
        const editing = typeof editorDirty !== 'undefined' && editorDirty;
        const merged = !editing && generation===sentGeneration ? mergeCopies(base, state, remote.state) : null;
        if (merged) {
          base = structuredClone(remote.state);
          revision = remote.revision;
          state = merged;
          generation++;
          if (typeof window!=='undefined') {
            window.dispatchEvent(new CustomEvent('space-sync', { detail: structuredClone(state) }));
          }
          await persist();
          // Retry once against the newer revision; another collision is retained.
          const mergeGeneration = generation;
          const mergedState = state;
          const mergedResult = await cloudOrServerWrite(revision, mergedState);
          if (!mergedResult.conflict) {
            revision=mergedResult.revision;
            base=structuredClone(mergedState);
            pending=generation!==mergeGeneration;
            server=true;
            await persist();
            status('Сохранено на устройстве и сервере');
            return;
          }
        }
        conflict = true;
        await persist();
        status('Конфликт синхронизации — локальная копия сохранена');
        return;
      }
      revision = result.revision;
      base = structuredClone(sentState);
      server = true;
      lastError = '';
      retryAfter = 0;
      pending = generation !== sentGeneration;
      await persist();
      status(pending ? 'На устройстве сохранено · ожидает обмена' : 'Сохранено на устройстве и сервере');
    } catch (error) {
      server=false;
      lastError=error?.message||'Облако недоступно';
      retryAfter=Date.now()+15000;
      status(cloud ? 'На устройстве сохранено · облачный обмен недоступен' : 'Сохранено на устройстве · офлайн');
    }
  }

  async function init(defaultState, onStatus) {
    statusCallback = onStatus;
    if (cloud) await cloud.ready();
    await open();
    const local = await localRead();
    state = local?.state || defaultState;
    revision = local?.revision || 0;
    base = local?.base;
    pending = !!local?.pending;
    conflict = !!local?.conflict;
    // Open the saved device copy immediately. Cloud exchange runs after the UI opens.
    if (local && !localOnly) {
      status(conflict ? 'Конфликт синхронизации — локальная копия сохранена' :
        pending ? 'На устройстве сохранено · ожидает обмена' : 'Открыта копия устройства · проверяем облако');
      return state;
    }
    if (!localOnly) {
      try {
        const remote = await initialRemoteRead();
        server = true;
        lastError = '';
        if (conflict || (local && pending && remote.revision !== revision) ||
            (local && remote.revision !== revision && hasRecords(state) && !hasRecords(remote.state))) {
          await holdConflict();
        } else if (pending) {
          await syncRemote();
        } else if (remote.state) {
          if (local && remote.revision !== revision) await backup('Перед получением облачной версии');
          state = remote.state;
          revision = remote.revision;
          base = structuredClone(remote.state);
          status('Сохранено на устройстве и сервере');
        } else {
          pending = true;
          await syncRemote();
        }
      } catch { status(cloud ? 'На устройстве · облачная база недоступна' : 'Сохранение на устройстве · офлайн'); }
    } else { status('Сохранение на устройстве'); }
    await persist();
    return state;
  }

  function save(nextState) {
    const snapshot = structuredClone(nextState);
    generation++;
    state = snapshot;
    pending = !localOnly;
    // Start the device write immediately, even while a cloud request is in flight.
    const persisted = persist();
    persisted.catch(() => {});
    writeQueue = writeQueue.catch(() => {}).then(async () => {
      await persisted;
      status(conflict ? 'Конфликт — локальная копия сохранена' : 'Сохранено на устройстве');
      if(Date.now()>=retryAfter) await syncRemote();
    });
    return writeQueue;
  }

  async function performSync(canApply = () => true) {
    if (localOnly || conflict) return state;
    const startedGeneration = generation;
    const stillCurrent = () => startedGeneration === generation && canApply();
    if (pending) await syncRemote();
    else {
      try {
        if(base && revision>0 && JSON.stringify(state)===JSON.stringify(base)) {
          const current=await remoteRevision();
          if(current===revision && startedGeneration===generation) {
            server=true;lastError='';
            status('Сохранено на устройстве и сервере');
            return state;
          }
        }
        const remote = await remoteRead();
        if (startedGeneration !== generation) return state;
        server = true;
        const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
        if(remote.state && !same(state,remote.state) &&
            ((!base && hasRecords(state)) || (base && !same(state,base)))) {
          await holdConflict();
          return state;
        }
        if(!remote.state && revision===0 && hasRecords(state)) {
          pending=true;
          await persist();
          await syncRemote();
          return state;
        }
        if (remote.revision !== revision && hasRecords(state) && !hasRecords(remote.state)) {
          await holdConflict();
          return state;
        }
        if (remote.state && (remote.revision !== revision || !same(state,remote.state)) && stillCurrent()) {
          const previous = { state, revision, pending, conflict, base };
          await backup('Перед получением облачной версии');
          if (!stillCurrent()) return state;
          state = remote.state;
          revision = remote.revision;
          base = structuredClone(remote.state);
          await persist();
          if (!stillCurrent() && startedGeneration === generation) {
            ({ state, revision, pending, conflict, base } = previous);
            await persist();
          }
        }
        status('Сохранено на устройстве и сервере');
      } catch (error) {
        server=false;
        lastError=error?.message||'Облако недоступно';
        status(cloud ? 'На устройстве · облачный обмен недоступен' : 'Сохранено на устройстве · офлайн');
      }
    }
    return state;
  }
  function sync(canApply) {
    const operation = writeQueue.catch(() => {}).then(() => performSync(canApply));
    writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  function syncBoth() {
    const operation=writeQueue.catch(()=>{}).then(async()=>{
      if(localOnly) throw new Error('Для обмена открой опубликованную версию.');
      if(base && revision>0 && await remoteRevision()===revision) {
        if(JSON.stringify(state)!==JSON.stringify(base)) {
          pending=true;conflict=false;
          await persist();
          await syncRemote();
          if(pending||conflict||!server) throw new Error(lastError||'Не удалось отправить записи.');
        } else {server=true;lastError='';}
        return state;
      }
      const remote=await remoteRead();
      const started=generation;
      if(!remote.state) {
        revision=remote.revision||0;
        conflict=false;
        pending=true;
        await persist();
        await syncRemote();
        if(pending||conflict||!server) throw new Error(lastError || (conflict
          ? 'Обнаружены разные версии записей.'
          : 'Не удалось отправить данные. Копия устройства сохранена.'));
        return state;
      }
      if(JSON.stringify(state)===JSON.stringify(remote.state)) {
        revision=remote.revision;
        base=structuredClone(remote.state);
        pending=false;conflict=false;server=true;
        await persist();
        return state;
      }
      await backup('Перед ручным объединением');
      if(started!==generation) throw new Error('Записи изменились. Повтори обмен.');
      let merged=mergeCopies(base,state,remote.state);
      if(!merged) {
        // Without a common copy, keep both versions of differing records.
        merged={...remote.state,...state,settings:{...remote.state.settings,...state.settings}};
        for(const key of ['records','folders','tags','templates','extraSections']) {
          const theirs=Array.isArray(remote.state[key])?remote.state[key]:[];
          const ours=Array.isArray(state[key])?state[key]:[];
          const byId=new Map(theirs.map(item=>[item.id,structuredClone(item)]));
          for(const item of ours) {
            const other=byId.get(item.id);
            if(!other || JSON.stringify(other)===JSON.stringify(item)) byId.set(item.id,structuredClone(item));
            else if(key==='records') {
              const copy=structuredClone(item);
              copy.id=item.id+'-copy-'+revision;
              byId.set(copy.id,copy);
            } else byId.set(item.id,structuredClone(item));
          }
          merged[key]=[...byId.values()];
        }
      }
      state=merged;
      revision=remote.revision;
      base=structuredClone(remote.state);
      conflict=false;
      pending=JSON.stringify(merged)!==JSON.stringify(remote.state);
      server=true;
      generation++;
      await persist();
      if(pending) await syncRemote();
      if(pending||conflict||!server) throw new Error(lastError || (conflict
        ? 'Обнаружены разные версии записей. Копия устройства сохранена.'
        : 'Обмен не завершён. Копия устройства сохранена.'));
      return state;
    });
    writeQueue=operation.then(()=>undefined,()=>undefined);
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
    base = structuredClone(remote.state);
    pending = false;
    conflict = false;
    await persist();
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

  return { init, save, sync, syncBoth, getRemote, useRemote, useLocal, getRecovery, info: () => ({ server, lastError, cloud: !!cloud, demo: !!cloud?.demo, localOnly, conflict, revision, pending }) };
})();
