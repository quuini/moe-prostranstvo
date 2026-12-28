// Optional cloud transport for the hosted edition.
const SpaceCloud = (() => {
  const config = window.SPACE_CLOUD_CONFIG;
  const client = window.supabase.createClient(config.url, config.publishableKey);
  let user;
  let session;
  client.auth.onAuthStateChange((_event, next) => { session=next; });

  async function ready() {
    const result = await client.auth.getSession();
    if (result.error) throw result.error;
    session=result.data.session;
    user = session?.user;
    if (user) return;
    await new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'cloud-login';
      dialog.innerHTML = `<h2>Вход в Моё пространство</h2>
        <p>Один аккаунт для телефона и компьютера.</p>
        <form><label>Электронная почта<input name="email" type="email" autocomplete="email" required></label>
        <label>Пароль<input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
        <p role="status" class="cloud-message"></p>
        <div class="modal-actions"><button class="primary" type="submit">Войти</button>
        <button class="secondary" type="button" data-register>Создать аккаунт</button></div></form>`;
      document.body.append(dialog);
      dialog.addEventListener('cancel', event => event.preventDefault());
      const form = dialog.querySelector('form');
      const message = dialog.querySelector('.cloud-message');
      async function submit(register) {
        if (!form.reportValidity()) return;
        const fields = new FormData(form);
        const credentials = { email: String(fields.get('email')).trim(), password: String(fields.get('password')) };
        const buttons = [...form.querySelectorAll('button')];
        buttons.forEach(button => button.disabled = true);
        try {
          const response = register
            ? await client.auth.signUp({ ...credentials, options: { emailRedirectTo: location.origin + location.pathname } })
            : await client.auth.signInWithPassword(credentials);
          if (response.error) throw response.error;
          if (!response.data.session) {
            message.textContent = 'Проверь почту и подтверди регистрацию, затем войди.';
            return;
          }
          session=response.data.session;
          user = session.user;
          form.reset();
          dialog.close();
          dialog.remove();
          resolve();
        } catch (error) {
          message.textContent = error.message || 'Не удалось войти.';
        } finally { buttons.forEach(button => button.disabled = false); }
      }
      form.onsubmit = event => { event.preventDefault(); submit(false); };
      dialog.querySelector('[data-register]').onclick = () => submit(true);
      dialog.showModal();
    });
  }

  // Use the current signed-in session for data requests without waiting on
  // the client's background session queue.
  async function snapshots(method, filters={}, body) {
    if(!session?.access_token || !user) throw new Error('Войди в аккаунт заново.');
    window.dispatchEvent(new CustomEvent('space-sync-progress',{
      detail:method==='GET'?'Получаем записи…':'Отправляем записи…'
    }));
    const url=new URL(config.url.replace(/\/$/,'')+'/rest/v1/space_snapshots');
    const revisionOnly=filters.revisionOnly===true;
    url.searchParams.set('select',method==='GET'&&!revisionOnly?'revision,state':'revision');
    if(method!=='POST') url.searchParams.set('user_id','eq.'+user.id);
    for(const [key,value] of Object.entries(filters)) if(key!=='revisionOnly') url.searchParams.set(key,'eq.'+value);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),60000);
    try {
      const response=await fetch(url,{
        method, signal:controller.signal,
        headers:{apikey:config.publishableKey,Authorization:'Bearer '+session.access_token,
          'Content-Type':'application/json',Prefer:'return=representation'},
        ...(body?{body:JSON.stringify(body)}:{})
      });
      const data=await response.json();
      if(!response.ok) {
        if(data.code==='23505') return {conflict:true};
        const stage=method==='GET'?'чтение':'сохранение';
        throw new Error('Облако '+response.status+' · '+stage+': '+(data.message||'обмен не выполнен.'));
      }
      return {row:Array.isArray(data)?data[0]:data};
    } catch(error) {
      if(controller.signal.aborted) throw new Error(method==='GET'
        ? 'Получение записей заняло больше минуты. Копия устройства сохранена.'
        : 'Отправка записей заняла больше минуты. Копия устройства сохранена.');
      if(error instanceof TypeError) throw new Error('Не удалось связаться с облаком через браузер. Копия устройства сохранена.');
      throw error;
    } finally {clearTimeout(timer);}
  }
  // Keep the stored data lossless while reducing the size of large snapshots.
  async function packState(state) {
    if(typeof CompressionStream==='undefined') return state;
    const json=JSON.stringify(state);
    if(json.length<131072) return state;
    try {
      const stream=new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
      const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
      let binary='';
      for(let i=0;i<bytes.length;i+=32768)
        binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
      const data=btoa(binary);
      return data.length<json.length*0.9 ? {__spaceEncoding:'gzip-base64-v1',data} : state;
    } catch { return state; }
  }
  async function unpackState(state) {
    if(state?.__spaceEncoding!=='gzip-base64-v1') return state;
    if(typeof DecompressionStream==='undefined')
      throw new Error('Для открытия облачной копии нужен обновлённый браузер.');
    try {
      const binary=atob(state.data);
      const bytes=Uint8Array.from(binary,character=>character.charCodeAt(0));
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return JSON.parse(await new Response(stream).text());
    } catch { throw new Error('Не удалось прочитать сжатую копию. Данные устройства сохранены.'); }
  }
  async function read() {
    const {row}=await snapshots('GET');
    return row ? {...row,state:await unpackState(row.state)} : { revision:0, state:null };
  }
  async function readRevision() {
    const {row}=await snapshots('GET',{revisionOnly:true});
    return row?.revision||0;
  }

  async function write(revision, state) {
    const next = revision + 1;
    const packed=await packState(state);
    const result=revision===0
      ? await snapshots('POST',{}, {user_id:user.id,revision:next,state:packed})
      : await snapshots('PATCH',{revision}, {revision:next,state:packed});
    if(result.conflict || !result.row) return {conflict:true};
    return {revision:result.row.revision};
  }

  async function signOut() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    location.reload();
  }
  // Check only service availability, without reading personal records.
  async function connectionMessage() {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),5000);
    try {
      const response=await fetch(config.url.replace(/\/$/,'')+'/auth/v1/health',{
        headers:{apikey:config.publishableKey},signal:controller.signal
      });
      return response.ok
        ? 'Сервис отвечает, но обмен записями не завершился. Открой приложение заново и проверь, что на обоих устройствах один аккаунт.'
        : 'Облачный сервис вернул ошибку '+response.status+'. Записи на устройстве сохранены.';
    } catch {
      return 'Браузер не смог связаться с облаком. Проверь интернет и попробуй открыть приложение в Chrome.';
    } finally {clearTimeout(timer);}
  }
  return { ready, read, readRevision, write, signOut, connectionMessage, userId: () => user?.id };
})();
