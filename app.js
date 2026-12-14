'use strict';

const STORAGE_KEY = 'plan-todo-tasks-v1';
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

let tasks = loadTasks();
let currentFilter = 'all';
let toastTimer;

function loadTasks() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((task) =>
      task && typeof task.id === 'string' &&
      typeof task.text === 'string' && task.text.trim() &&
      typeof task.completed === 'boolean'
    ).map((task) => ({
      id: task.id,
      text: task.text.trim().slice(0, 160),
      completed: task.completed,
      createdAt: Number.isFinite(task.createdAt) ? task.createdAt : Date.now(),
    }));
  } catch (error) {
    console.warn('Не удалось прочитать сохранённые задачи:', error);
    return [];
  }
}

function saveTasks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch (error) {
    console.error('Не удалось сохранить задачи:', error);
    showToast('Не удалось сохранить изменения в браузере.');
  }
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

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
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3');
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

function addTask(text) {
  const cleanText = text.trim();
  if (!cleanText) return;
  tasks.unshift({ id: createId(), text: cleanText, completed: false, createdAt: Date.now() });
  saveTasks();
  currentFilter = 'all';
  render();
  showToast('Задача добавлена');
}

function toggleTask(id) {
  tasks = tasks.map((task) => task.id === id ? { ...task, completed: !task.completed } : task);
  saveTasks();
  render();
}

function deleteTask(id) {
  tasks = tasks.filter((task) => task.id !== id);
  saveTasks();
  render();
  showToast('Задача удалена');
}

function clearCompleted() {
  const completedCount = tasks.filter((task) => task.completed).length;
  if (!completedCount) return;
  tasks = tasks.filter((task) => !task.completed);
  saveTasks();
  render();
  showToast(`Удалено выполненных задач: ${completedCount}`);
}

taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  addTask(taskInput.value);
  taskInput.value = '';
  taskInput.focus();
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

render();
