// Код відновлення: створення в акаунті та скидання забутого пароля. Потрібна мережа.
globalThis.KomunalkaRecovery = (() => {
  const el = id => document.getElementById(id);
  const messages = {
    INVALID_RECOVERY: 'Логін або код відновлення не підходить.',
    WRONG_PASSWORD: 'Неправильний поточний пароль.',
    PASSWORD_REQUIRED_FIRST: 'Спочатку задайте пароль для цього акаунта.',
    PASSWORD_TOO_SHORT: 'Пароль має містити щонайменше 8 символів.',
    PASSWORD_TOO_WEAK: 'Пароль надто простий. Оберіть складніший.',
    TOO_MANY_ATTEMPTS: 'Забагато спроб. Спробуйте пізніше.'
  };
  async function send(body, status) {
    try {
      const data = await (await secureFetch('POST', {}, body)).json();
      if (!data.success) status.textContent = messages[data.error] || 'Не вдалося виконати дію.';
      return data;
    } catch {
      status.textContent = 'Немає зв’язку. Перевірте інтернет і спробуйте ще раз.';
      return {};
    }
  }
  function wire(dialogId, formId, submit) {
    const dialog = el(dialogId), form = el(formId), status = form?.querySelector('[role=status]');
    if (!dialog || !form) return;
    const reset = () => { form.reset(); status.textContent = ''; const code = el('recoveryCodeOutput'); if (code) code.textContent = ''; };
    form.querySelector('[data-close]').addEventListener('click', () => { reset(); dialog.close ? dialog.close() : dialog.removeAttribute('open'); });
    dialog.addEventListener('close', reset);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('[type=submit]');
      button.disabled = true; status.textContent = 'Зачекайте…';
      try { await submit(status); } finally { button.disabled = false; }
    });
    return () => { if (!dialog.open) { reset(); dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', ''); } };
  }
  const recoveryCreateOpen = wire('recoveryCreateDialog', 'recoveryCreateForm', async status => {
    const data = await send({action: 'recovery_create', password: el('recoveryPassword').value}, status);
    if (!data.success) return;
    el('recoveryCodeOutput').textContent = data.code;
    el('recoveryPassword').value = '';
    status.textContent = 'Запишіть код і зберігайте окремо. Він показується один раз і замінює попередній.';
  });
  const recoveryOpen = wire('recoveryDialog', 'recoveryForm', async status => {
    const data = await send({action: 'recover_password', login: el('recoveryLogin').value, code: el('recoveryCode').value, newPass: el('recoveryNewPass').value}, status);
    if (!data.success) return;
    el('recoveryForm').reset();
    status.textContent = 'Пароль змінено. Закрийте вікно та увійдіть із новим паролем. Створіть новий код в акаунті.';
  });
  return {recoveryOpen, recoveryCreateOpen};
})();
