(() => {
  const $ = (s) => document.querySelector(s);
  const loginForm = $('#login-form');
  const registerForm = $('#register-form');
  const card = $('#auth-card');
  const signedCard = $('#signed-card');
  const message = $('#form-message');
  let mode = 'login';

  function setMode(next) {
    mode = next;
    const isLogin = mode === 'login';
    loginForm.hidden = !isLogin;
    registerForm.hidden = isLogin;
    $('#mode-login').classList.toggle('active', isLogin);
    $('#mode-register').classList.toggle('active', !isLogin);
    $('#mode-login').setAttribute('aria-selected', String(isLogin));
    $('#mode-register').setAttribute('aria-selected', String(!isLogin));
    $('#form-eyebrow').textContent = isLogin ? 'आपका स्वागत है' : 'नई शुरुआत';
    $('#form-title').innerHTML = isLogin ? 'फिर से <span>आइए।</span>' : 'अपना खाता <span>बनाएँ।</span>';
    $('#form-subtitle').textContent = isLogin ? 'अपने खाते में प्रवेश करें।' : 'कथालोक की कहानियों से जुड़ें।';
    message.textContent = '';
    message.className = 'form-message';
  }

  function showMessage(text, success = false) {
    message.textContent = text;
    message.className = `form-message${success ? ' success' : ''}`;
  }

  async function send(url, payload) {
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'अभी प्रवेश नहीं हो सका। फिर कोशिश करें।');
    return data;
  }

  function completeLogin(result) {
    if (result.role === 'admin') window.location.assign('/admin');
    else window.location.assign('/');
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage('प्रवेश किया जा रहा है…', true);
    try {
      const result = await send('/api/auth/login', { email: $('#login-email').value.trim(), password: $('#login-password').value });
      completeLogin(result);
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; }
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = $('#register-password').value;
    const confirm = $('#register-confirm').value;
    if (password !== confirm) return showMessage('दोनों पासवर्ड एक जैसे होने चाहिए।');
    const button = registerForm.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage('आपका खाता बनाया जा रहा है…', true);
    try {
      const result = await send('/api/auth/register', {
        displayName: $('#register-name').value.trim(),
        email: $('#register-email').value.trim(),
        password
      });
      completeLogin(result);
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; }
  });

  $('#mode-login').addEventListener('click', () => setMode('login'));
  $('#mode-register').addEventListener('click', () => setMode('register'));

  $('#logout-button').addEventListener('click', async () => {
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
      const session = await response.json();
      const result = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': session.csrfToken || '' } });
      if (!result.ok) throw new Error('अभी बाहर नहीं निकल सके।');
      window.location.assign('/');
    } catch (error) { $('#signed-description').textContent = error.message; }
  });

  async function checkSession() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'register') setMode('register');
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (!response.ok) return;
      const account = await response.json();
      if (account.role === 'admin') return window.location.assign('/admin');
      card.hidden = true;
      signedCard.hidden = false;
      $('#signed-title').textContent = `नमस्ते, ${account.displayName}।`;
      $('#signed-description').textContent = account.email;
    } catch { /* The visitor is not signed in. */ }
  }
  checkSession();
})();
