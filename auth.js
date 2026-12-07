(() => {
  const overlay = document.querySelector('#auth-overlay');
  window.addEventListener('dashboard-ready', () => overlay.classList.add('auth-hidden'));
  window.addEventListener('login-required', () => overlay.classList.remove('auth-hidden'));

  const emailForm = document.querySelector('#email-form');
  const codeForm = document.querySelector('#code-form');
  const emailInput = document.querySelector('#login-email');
  const codeInput = document.querySelector('#login-code');
  const message = document.querySelector('#auth-message');
  const emailText = document.querySelector('#email-target');
  const request = async (path, body) => {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a solicitação.');
    return data;
  };
  const setMessage = text => { message.textContent = text || ''; };
  const setLoading = (form, isLoading) => {
    const button = form.querySelector('button[type="submit"]');
    button.disabled = isLoading;
    button.textContent = isLoading ? 'Aguarde...' : button.dataset.label;
  };
  emailForm.addEventListener('submit', async event => {
    event.preventDefault();
    setMessage('');
    setLoading(emailForm, true);
    try {
      await request('/api/auth/request-code', { email: emailInput.value.trim() });
      emailText.textContent = emailInput.value.trim();
      emailForm.classList.add('auth-hidden');
      codeForm.classList.remove('auth-hidden');
      codeInput.focus();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(emailForm, false);
    }
  });
  codeForm.addEventListener('submit', async event => {
    event.preventDefault();
    const code = codeInput.value.replace(/\D/g, '');
    if (code.length !== 8) return setMessage('Informe os 8 dígitos recebidos por e-mail.');
    setMessage('');
    setLoading(codeForm, true);
    try {
      const result = await request('/api/auth/verify-code', { email: emailInput.value.trim(), code });
      sessionStorage.setItem('accessToken', result.accessToken);
      overlay.classList.add('auth-hidden');
      window.dispatchEvent(new Event('session-ready'));
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(codeForm, false);
    }
  });
  document.querySelector('#change-email').addEventListener('click', () => {
    codeForm.classList.add('auth-hidden');
    emailForm.classList.remove('auth-hidden');
    setMessage('');
    emailInput.focus();
  });
})();
