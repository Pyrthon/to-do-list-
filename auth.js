'use strict';

const form = document.querySelector('#auth-form');
const usernameInput = document.querySelector('#username');
const passwordInput = document.querySelector('#password');
const password2Input = document.querySelector('#password2');
const repeatField = document.querySelector('#repeat-field');
const errorBox = document.querySelector('#auth-error');
const submitButton = document.querySelector('#auth-submit');
const title = document.querySelector('#auth-title');
const subtitle = document.querySelector('#auth-subtitle');
const tabs = [...document.querySelectorAll('[data-mode]')];

let mode = 'login';

function setMode(next) {
  mode = next;
  const isRegister = mode === 'register';
  tabs.forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  repeatField.hidden = !isRegister;
  password2Input.required = isRegister;
  passwordInput.autocomplete = isRegister ? 'new-password' : 'current-password';
  title.textContent = isRegister ? 'Создай аккаунт' : 'С возвращением';
  subtitle.textContent = isRegister
    ? 'Зарегистрируйся — и задачи будут доступны только тебе.'
    : 'Войди, чтобы увидеть свои задачи.';
  submitButton.textContent = isRegister ? 'Зарегистрироваться' : 'Войти';
  hideError();
  usernameInput.focus();
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function hideError() {
  errorBox.hidden = true;
  errorBox.textContent = '';
}

tabs.forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.mode)));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideError();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
    showError('Логин: 3–32 символа, латиница, цифры, _ . -');
    return;
  }
  if (password.length < 6) {
    showError('Пароль должен быть не короче 6 символов');
    return;
  }
  if (mode === 'register' && password !== password2Input.value) {
    showError('Пароли не совпадают');
    return;
  }

  submitButton.disabled = true;
  try {
    const response = await fetch(`/api/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showError(data.error || 'Не получилось. Попробуй ещё раз.');
      return;
    }
    window.location.href = '/';
  } catch (error) {
    console.error(error);
    showError('Сервер недоступен. Проверь, что запущен server.py');
  } finally {
    submitButton.disabled = false;
  }
});

setMode(new URLSearchParams(window.location.search).get('mode') === 'register' ? 'register' : 'login');
