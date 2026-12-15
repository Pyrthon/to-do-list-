'use strict';

const taskForm = document.querySelector('#task-form');
const taskInput = document.querySelector('#task-input');
const taskList = document.querySelector('#task-list');
const emptyState = document.querySelector('#empty-state');
const emptyTitle = document.querySelector('#empty-title');
const emptyCopy = document.querySelector('#empty-copy');
const taskSummary = document.querySelector('#task-summary');
const progressValue = document.querySelector('#progress-value');
const progressFill = document.querySelector('#progress-fill');
const remainingLabel = document.querySelector('#remaining-label');
const clearCompletedButton = document.querySelector('#clear-completed');
const toast = document.querySelector('#toast');
const filterButtons = [...document.querySelectorAll('[data-filter]')];
const userInfo = document.querySelector('#user-info');
const logoutButton = document.querySelector('#logout-button');

let tasks = [];
let currentFilter = 'all';
let toastTimer;

// ---------- состояние аутентификации ----------

async function ensureLoggedIn() {
  try {
    const response = await fetch('/api/me');
    if (response.status === 401) {
      window.location.href = '/login';
      return false;
    }
    const data = await response.json();
    if (data.username) {
      userInfo.hidden = false;
      userInfo.textContent = `👤 ${data.username}`;
    }
    return true;
  } catch (error) {
    console.error('Не удалось проверить вход:', error);
    return false;
  }
}

async function logout() {
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch (error) {
    console.error('Ошибка выхода:', error);
  }
  window.location.href = '/login';
}

logoutButton.addEventListener('click', logout);

// ---------- загрузка задач из API ----------

async function loadTasks() {
  try {
    const response = await fetch('/api/tasks');
    if (response.status === 401) {
      window.location.href = '/login';
      return;
    }
    const data = await response.json();
    tasks = (data.tasks || []).map((task) => ({
      id: String(task.id),
      text: task.text,
      completed: Boolean(task.completed),
      createdAt: task.createdAt,
    }));
  } catch (error) {
    console.error('Не удалось загрузить задачи:', error);
    showToast('Не удалось загрузить задачи.');
    return;
  }
  render();
}

// ---------- API-операции над задачами ----------

async function apiAddTask(text) {
  const response = await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    showToast(data.error || 'Не удалось добавить задачу.');
    return false;
  }
  return true;
}

async function apiToggleTask(id) {
  const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed: !tasks.find((t) => t.id === id)?.completed }),
  });
  if (!response.ok) return false;
  await loadTasks();
  render();
  return true;
}

async function apiDeleteTask(id) {
  const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!response.ok) return false;
  await loadTasks();
  render();
  return true;
}

async function apiClearCompleted() {
  const response = await fetch('/api/tasks', { method: 'DELETE' });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    showToast(data.error || 'Не удалось удалить выполненные задачи.');
    return false;
  }
  await loadTasks();
  render();
  return true;
}

// ---------- рендер и UI-логика (без изменений, кроме load) ----------

function formatDate(timestamp) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(timestamp));
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2400);
}

function makeCheckIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M3 8.2 6.4 11.4 13 4.8');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function makeTrashIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function createTaskElement(task) {
  const item = document.createElement('li');
  item.className = `task-item${task.completed ? ' is-completed' : ''}`;
  item.dataset.id = task.id;

  const checkButton = document.createElement('button');
  checkButton.className = 'task-check';
  checkButton.type = 'button';
  checkButton.setAttribute('aria-label', task.completed ? 'Вернуть задачу в активные' : 'Отметить задачу выполненной');
  checkButton.setAttribute('aria-pressed', String(task.completed));
  if (task.completed) checkButton.append(makeCheckIcon());
  checkButton.addEventListener('click', () => toggleTask(task.id));

  const content = document.createElement('div');
  content.className = 'task-content';
  const text = document.createElement('span');
  text.className = 'task-text';
  text.textContent = task.text;
  const meta = document.createElement('span');
  meta.className = 'task-meta';
  meta.textContent = `Добавлена ${formatDate(task.createdAt)}`;
  content.append(text, meta);

  const deleteButton = document.createElement('button');
  deleteButton.className = 'delete-button';
  deleteButton.type = 'button';
  deleteButton.setAttribute('aria-label', `Удалить задачу: ${task.text}`);
  deleteButton.append(makeTrashIcon());
  deleteButton.addEventListener('click', () => deleteTask(task.id));

  item.append(checkButton, content, deleteButton);
  return item;
}

function getVisibleTasks() {
  if (currentFilter === 'active') return tasks.filter((task) => !task.completed);
  if (currentFilter === 'completed') return tasks.filter((task) => task.completed);
  return tasks;
}

function render() {
  const completedCount = tasks.filter((task) => task.completed).length;
  const activeCount = tasks.length - completedCount;
  const percent = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  document.querySelector('#count-all').textContent = String(tasks.length);
  document.querySelector('#count-active').textContent = String(activeCount);
  document.querySelector('#count-completed').textContent = String(completedCount);
  progressValue.textContent = `${percent}%`;
  progressFill.style.width = `${percent}%`;
  remainingLabel.textContent = `${activeCount} ${pluralize(activeCount, 'задача осталась', 'задачи осталось', 'задач осталось')}`;
  taskSummary.textContent = tasks.length
    ? `${activeCount} активных · ${completedCount} выполнено`
    : 'Пока задач нет';
  clearCompletedButton.disabled = completedCount === 0;

  filterButtons.forEach((button) => {
    const active = button.dataset.filter === currentFilter;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  taskList.replaceChildren(...getVisibleTasks().map(createTaskElement));
  const hasVisibleTasks = getVisibleTasks().length > 0;
  emptyState.hidden = hasVisibleTasks;

  if (!tasks.length) {
    emptyTitle.textContent = 'Пока здесь чисто';
    emptyCopy.textContent = 'Добавь первую задачу — и пусть день станет продуктивнее.';
  } else if (!hasVisibleTasks && currentFilter === 'active') {
    emptyTitle.textContent = 'Все задачи выполнены!';
    emptyCopy.textContent = 'Отличная работа. Можно немного отдохнуть.';
  } else if (!hasVisibleTasks && currentFilter === 'completed') {
    emptyTitle.textContent = 'Пока нет выполненных задач';
    emptyCopy.textContent = 'Отмечай задачи галочкой, когда закончишь.';
  }
}

function pluralize(number, one, few, many) {
  const lastTwo = number % 100;
  const last = number % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

// ---------- действия над задачами (через API) ----------

async function addTask(text) {
  const cleanText = text.trim();
  if (!cleanText) return;
  const added = await apiAddTask(cleanText);
  if (added) {
    await loadTasks();
    render();
    showToast('Задача добавлена');
    taskInput.value = '';
    taskInput.focus();
  }
}

async function toggleTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const nextCompleted = !task.completed;
  const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed: nextCompleted }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    showToast(data.error || 'Не удалось обновить задачу.');
    return;
  }
  await loadTasks();
  render();
}

async function deleteTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const ok = await apiDeleteTask(id);
  if (ok) {
    showToast('Задача удалена');
  }
}

async function clearCompleted() {
  const completedCount = tasks.filter((task) => task.completed).length;
  if (!completedCount) return;
  const ok = await apiClearCompleted();
  if (ok) {
    showToast(`Удалено выполненных задач: ${completedCount}`);
  }
}

taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  addTask(taskInput.value);
});

filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    currentFilter = button.dataset.filter;
    render();
  });
});

clearCompletedButton.addEventListener('click', clearCompleted);

document.querySelector('#today-label').textContent = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'long', day: 'numeric', month: 'long',
}).format(new Date());

(async function init() {
  const loggedIn = await ensureLoggedIn();
  if (!loggedIn) return;
  await loadTasks();
})();
