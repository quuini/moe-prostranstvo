// Optional cloud transport for the hosted edition.
const SpaceCloud = (() => {
  const config = window.SPACE_CLOUD_CONFIG;
  const client = window.supabase.createClient(config.url, config.publishableKey);
  let user;

  async function ready() {
    const result = await client.auth.getSession();
    if (result.error) throw result.error;
    user = result.data.session?.user;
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
          user = response.data.session.user;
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

  async function read() {
    const { data, error } = await client.from('space_snapshots')
      .select('revision,state').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data || { revision: 0, state: null };
  }

  async function write(revision, state) {
    const next = revision + 1;
    let response;
    if (revision === 0) {
      response = await client.from('space_snapshots')
        .insert({ user_id: user.id, revision: next, state }).select('revision').single();
      if (response.error?.code === '23505') return { conflict: true };
    } else {
      response = await client.from('space_snapshots')
        .update({ revision: next, state }).eq('user_id', user.id).eq('revision', revision)
        .select('revision').maybeSingle();
      if (!response.error && !response.data) return { conflict: true };
    }
    if (response.error) throw response.error;
    return { revision: response.data.revision };
  }

  async function signOut() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    location.reload();
  }
  return { ready, read, write, signOut, userId: () => user?.id };
})();
