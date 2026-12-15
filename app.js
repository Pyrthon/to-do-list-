'use strict';

const taskForm = document.querySelector('#task-form');
const taskInput = document.querySelector('#task-input');
const taskDateInput = document.querySelector('#task-date');
const taskTimeInput = document.querySelector('#task-time');
const quickTodayButton = document.querySelector('#quick-today');
const quickTomorrowButton = document.querySelector('#quick-tomorrow');
const clearScheduleButton = document.querySelector('#clear-schedule');
const taskList = document.querySelector('#task-list');
const emptyState = document.querySelector('#empty-state');
const emptyTitle = document.querySelector('#empty-title');
const emptyCopy = document.querySelector('#empty-copy');
const taskSummary = document.querySelector('#task-summary');
const tasksHeading = document.querySelector('#tasks-heading');
const clearDateFilterButton = document.querySelector('#clear-date-filter');
const progressValue = document.querySelector('#progress-value');
const progressFill = document.querySelector('#progress-fill');
const remainingLabel = document.querySelector('#remaining-label');
const clearCompletedButton = document.querySelector('#clear-completed');
const toast = document.querySelector('#toast');
const filterButtons = [...document.querySelectorAll('[data-filter]')];
const userInfo = document.querySelector('#user-info');
const logoutButton = document.querySelector('#logout-button');
const calendarTitle = document.querySelector('#calendar-title');
const calendarSummary = document.querySelector('#calendar-summary');
const calendarGrid = document.querySelector('#calendar-grid');
const calendarPrev = document.querySelector('#calendar-prev');
const calendarNext = document.querySelector('#calendar-next');
const calendarToday = document.querySelector('#calendar-today');

const MONTHS_NOMINATIVE = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

let tasks = [];
let currentFilter = 'all';
let selectedDate = null;
let editingTaskId = null;
let toastTimer;

const now = new Date();
let calendarYear = now.getFullYear();
let calendarMonth = now.getMonth();

// ---------- работа с датами ----------

function pad2(value) {
  return String(value).padStart(2, '0');
}

function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseISODate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function todayISO() {
  return toISODate(new Date());
}

function addDaysISO(iso, days) {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

function formatShortDate(iso) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(parseISODate(iso)).replace('.', '');
}

function formatLongDate(iso) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(parseISODate(iso));
}

function dayLabel(iso) {
  const today = todayISO();
  if (iso === today) return 'Сегодня';
  if (iso === addDaysISO(today, 1)) return 'Завтра';
  if (iso === addDaysISO(today, -1)) return 'Вчера';
  const sameYear = parseISODate(iso).getFullYear() === new Date().getFullYear();
  return sameYear
    ? formatShortDate(iso)
    : `${formatShortDate(iso)} ${parseISODate(iso).getFullYear()}`;
}

function dueDateObject(task) {
  if (!task.dueDate) return null;
  const [year, month, day] = task.dueDate.split('-').map(Number);
  const [hours, minutes] = task.dueTime ? task.dueTime.split(':').map(Number) : [23, 59];
  return new Date(year, month - 1, day, hours, minutes, 0, 0);
}

function getDueInfo(task) {
  if (!task.dueDate) {
    return { text: 'Без даты', tone: 'muted', badge: '' };
  }
  const due = dueDateObject(task);
  const isOverdue = !task.completed && due.getTime() < Date.now();
  let badge = '';
  let tone = 'normal';
  if (task.completed) {
    tone = 'done';
  } else if (isOverdue) {
    badge = 'Просрочено';
    tone = 'overdue';
  } else if (task.dueDate === todayISO()) {
    badge = 'Сегодня';
    tone = 'today';
  } else if (task.dueDate === addDaysISO(todayISO(), 1)) {
    badge = 'Завтра';
  }
  const parts = [dayLabel(task.dueDate)];
  if (task.dueTime) parts.push(task.dueTime);
  return { text: parts.join(', '), tone, badge };
}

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
      dueDate: task.dueDate || null,
      dueTime: task.dueTime || null,
    }));
  } catch (error) {
    console.error('Не удалось загрузить задачи:', error);
    showToast('Не удалось загрузить задачи.');
    return;
  }
  render();
}

// ---------- API-операции над задачами ----------

async function apiAddTask(text, dueDate, dueTime) {
  const response = await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, dueDate, dueTime }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    showToast(data.error || 'Не удалось добавить задачу.');
    return false;
  }
  return true;
}

async function apiUpdateTask(id, payload) {
  const response = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    showToast(data.error || 'Не удалось обновить задачу.');
    return false;
  }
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

// ---------- рендер и UI-логика ----------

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

function makeCalendarIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M7 3v3m10-3v3M4 9h16M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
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

function createTaskEditor(task) {
  const editor = document.createElement('div');
  editor.className = 'task-editor';

  const dateLabel = document.createElement('label');
  dateLabel.className = 'editor-field';
  dateLabel.textContent = 'Дата';
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = task.dueDate || '';
  dateLabel.append(dateInput);

  const timeLabel = document.createElement('label');
  timeLabel.className = 'editor-field';
  timeLabel.textContent = 'Время';
  const timeInput = document.createElement('input');
  timeInput.type = 'time';
  timeInput.value = task.dueTime || '';
  timeLabel.append(timeInput);

  const actions = document.createElement('div');
  actions.className = 'editor-actions';

  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.className = 'editor-save';
  saveButton.textContent = 'Сохранить';
  saveButton.addEventListener('click', () => {
    saveTaskSchedule(task.id, dateInput.value || null, timeInput.value || null);
  });

  const clearButton = document.createElement('button');
  clearButton.type = 'button';
  clearButton.className = 'editor-clear';
  clearButton.textContent = 'Без даты';
  clearButton.addEventListener('click', () => {
    saveTaskSchedule(task.id, null, null);
  });

  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'editor-cancel';
  cancelButton.textContent = 'Отмена';
  cancelButton.addEventListener('click', () => {
    editingTaskId = null;
    render();
  });

  actions.append(saveButton, clearButton, cancelButton);
  editor.append(dateLabel, timeLabel, actions);
  return editor;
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
  const dueInfo = getDueInfo(task);
  const due = document.createElement('span');
  due.className = `task-due is-${dueInfo.tone}`;
  const dueIcon = makeCalendarIcon();
  dueIcon.classList.add('task-due-icon');
  due.append(dueIcon, document.createTextNode(dueInfo.text));
  meta.append(due);
  if (dueInfo.badge) {
    const badge = document.createElement('span');
    badge.className = `task-badge is-${dueInfo.tone}`;
    badge.textContent = dueInfo.badge;
    meta.append(badge);
  }

  content.append(text, meta);
  if (editingTaskId === task.id) {
    content.append(createTaskEditor(task));
  }

  const actions = document.createElement('div');
  actions.className = 'task-actions';

  const editButton = document.createElement('button');
  editButton.className = `edit-button${editingTaskId === task.id ? ' is-active' : ''}`;
  editButton.type = 'button';
  editButton.setAttribute('aria-label', `Изменить дату и время задачи: ${task.text}`);
  editButton.setAttribute('aria-expanded', String(editingTaskId === task.id));
  editButton.append(makeCalendarIcon());
  editButton.addEventListener('click', () => {
    editingTaskId = editingTaskId === task.id ? null : task.id;
    render();
  });

  const deleteButton = document.createElement('button');
  deleteButton.className = 'delete-button';
  deleteButton.type = 'button';
  deleteButton.setAttribute('aria-label', `Удалить задачу: ${task.text}`);
  deleteButton.append(makeTrashIcon());
  deleteButton.addEventListener('click', () => deleteTask(task.id));

  actions.append(editButton, deleteButton);
  item.append(checkButton, content, actions);
  return item;
}

function compareTasks(a, b) {
  if (a.dueDate && b.dueDate) {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    const aTime = a.dueTime || '99:99';
    const bTime = b.dueTime || '99:99';
    if (aTime !== bTime) return aTime < bTime ? -1 : 1;
    return a.createdAt - b.createdAt;
  }
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;
  return b.createdAt - a.createdAt;
}

function getScopedTasks() {
  if (!selectedDate) return tasks;
  return tasks.filter((task) => task.dueDate === selectedDate);
}

function getVisibleTasks(scopedTasks) {
  if (currentFilter === 'active') return scopedTasks.filter((task) => !task.completed);
  if (currentFilter === 'completed') return scopedTasks.filter((task) => task.completed);
  return scopedTasks;
}

function renderCalendar() {
  calendarTitle.textContent = `${MONTHS_NOMINATIVE[calendarMonth]} ${calendarYear}`;
  calendarGrid.replaceChildren();

  const firstDay = new Date(calendarYear, calendarMonth, 1);
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const offset = (firstDay.getDay() + 6) % 7;
  const today = todayISO();

  const monthPrefix = `${calendarYear}-${pad2(calendarMonth + 1)}`;
  const monthTasks = tasks.filter((task) => task.dueDate && task.dueDate.startsWith(monthPrefix));
  calendarSummary.textContent = monthTasks.length
    ? `${monthTasks.length} ${pluralize(monthTasks.length, 'задача', 'задачи', 'задач')} в этом месяце`
    : 'Нет задач с датами в этом месяце';

  for (let i = 0; i < offset; i += 1) {
    const filler = document.createElement('span');
    filler.className = 'calendar-filler';
    calendarGrid.append(filler);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${calendarYear}-${pad2(calendarMonth + 1)}-${pad2(day)}`;
    const dayTasks = tasks.filter((task) => task.dueDate === iso);
    const activeTasks = dayTasks.filter((task) => !task.completed);
    const hasOverdue = activeTasks.some((task) => {
      const due = dueDateObject(task);
      return due && due.getTime() < Date.now();
    });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'calendar-day';
    button.dataset.date = iso;
    if (iso === today) button.classList.add('is-today');
    if (iso === selectedDate) button.classList.add('is-selected');
    if (dayTasks.length) {
      button.classList.add('has-tasks');
      if (!activeTasks.length) button.classList.add('is-done');
      if (hasOverdue) button.classList.add('has-overdue');
    }
    const countLabel = dayTasks.length ? `, задач: ${dayTasks.length}` : '';
    button.setAttribute('aria-label', `${formatLongDate(iso)}${countLabel}`);
    button.setAttribute('aria-pressed', String(iso === selectedDate));

    const number = document.createElement('span');
    number.className = 'calendar-day-number';
    number.textContent = String(day);
    button.append(number);

    if (dayTasks.length) {
      const count = document.createElement('span');
      count.className = 'calendar-day-count';
      count.textContent = String(dayTasks.length);
      button.append(count);
    }

    button.addEventListener('click', () => {
      selectDate(selectedDate === iso ? null : iso);
    });
    calendarGrid.append(button);
  }

  const totalCells = offset + daysInMonth;
  const trailing = (7 - (totalCells % 7)) % 7;
  for (let i = 0; i < trailing; i += 1) {
    const filler = document.createElement('span');
    filler.className = 'calendar-filler';
    calendarGrid.append(filler);
  }
}

function selectDate(iso, syncInput = true) {
  selectedDate = iso;
  editingTaskId = null;
  if (iso && syncInput) {
    taskDateInput.value = iso;
    const date = parseISODate(iso);
    calendarYear = date.getFullYear();
    calendarMonth = date.getMonth();
  }
  render();
}

function render() {
  const scopedTasks = getScopedTasks();
  const completedCount = scopedTasks.filter((task) => task.completed).length;
  const activeCount = scopedTasks.length - completedCount;
  const percent = scopedTasks.length ? Math.round((completedCount / scopedTasks.length) * 100) : 0;

  document.querySelector('#count-all').textContent = String(scopedTasks.length);
  document.querySelector('#count-active').textContent = String(activeCount);
  document.querySelector('#count-completed').textContent = String(completedCount);
  progressValue.textContent = `${percent}%`;
  progressFill.style.width = `${percent}%`;
  remainingLabel.textContent = `${activeCount} ${pluralize(activeCount, 'задача осталась', 'задачи осталось', 'задач осталось')}`;

  tasksHeading.textContent = selectedDate ? `Дела на ${formatLongDate(selectedDate)}` : 'Список дел';
  clearDateFilterButton.hidden = !selectedDate;
  clearDateFilterButton.textContent = selectedDate ? `${dayLabel(selectedDate)} ×` : 'Все дни ×';

  if (selectedDate) {
    taskSummary.textContent = scopedTasks.length
      ? `${formatLongDate(selectedDate)} · ${activeCount} активных · ${completedCount} выполнено`
      : `${formatLongDate(selectedDate)} · задач нет`;
  } else {
    taskSummary.textContent = tasks.length
      ? `${activeCount} активных · ${completedCount} выполнено`
      : 'Пока задач нет';
  }
  clearCompletedButton.disabled = completedCount === 0;

  filterButtons.forEach((button) => {
    const active = button.dataset.filter === currentFilter;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  const visibleTasks = getVisibleTasks(scopedTasks).slice().sort(compareTasks);
  taskList.replaceChildren(...visibleTasks.map(createTaskElement));
  const hasVisibleTasks = visibleTasks.length > 0;
  emptyState.hidden = hasVisibleTasks;

  if (!scopedTasks.length && selectedDate) {
    emptyTitle.textContent = 'На этот день задач нет';
    emptyCopy.textContent = 'Добавь задачу на выбранную дату или выбери другой день в календаре.';
  } else if (!scopedTasks.length) {
    emptyTitle.textContent = 'Пока здесь чисто';
    emptyCopy.textContent = 'Добавь первую задачу — и пусть день станет продуктивнее.';
  } else if (!hasVisibleTasks && currentFilter === 'active') {
    emptyTitle.textContent = 'Все задачи выполнены!';
    emptyCopy.textContent = 'Отличная работа. Можно немного отдохнуть.';
  } else if (!hasVisibleTasks && currentFilter === 'completed') {
    emptyTitle.textContent = 'Пока нет выполненных задач';
    emptyCopy.textContent = 'Отмечай задачи галочкой, когда закончишь.';
  }

  renderCalendar();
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
  let dueDate = taskDateInput.value || null;
  const dueTime = taskTimeInput.value || null;
  if (dueTime && !dueDate) {
    dueDate = todayISO();
    taskDateInput.value = dueDate;
  }
  const added = await apiAddTask(cleanText, dueDate, dueTime);
  if (added) {
    await loadTasks();
    if (selectedDate && dueDate !== selectedDate) {
      selectedDate = dueDate || null;
      if (selectedDate) {
        const date = parseISODate(selectedDate);
        calendarYear = date.getFullYear();
        calendarMonth = date.getMonth();
      }
    }
    render();
    showToast(dueDate ? `Задача добавлена на ${dayLabel(dueDate).toLowerCase()}` : 'Задача добавлена');
    taskInput.value = '';
    taskTimeInput.value = '';
    taskInput.focus();
  }
}

async function toggleTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const ok = await apiUpdateTask(id, { completed: !task.completed });
  if (!ok) return;
  await loadTasks();
  render();
}

async function saveTaskSchedule(id, dueDate, dueTime) {
  if (dueTime && !dueDate) dueDate = todayISO();
  const ok = await apiUpdateTask(id, { dueDate, dueTime });
  if (!ok) return;
  editingTaskId = null;
  await loadTasks();
  render();
  showToast(dueDate ? `Срок изменён: ${dayLabel(dueDate).toLowerCase()}${dueTime ? `, ${dueTime}` : ''}` : 'Задача перенесена в «Без даты»');
}

async function deleteTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const ok = await apiDeleteTask(id);
  if (ok) {
    if (editingTaskId === id) editingTaskId = null;
    showToast('Задача удалена');
  }
}

async function clearCompleted() {
  const completedCount = getScopedTasks().filter((task) => task.completed).length;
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

quickTodayButton.addEventListener('click', () => {
  taskDateInput.value = todayISO();
});

quickTomorrowButton.addEventListener('click', () => {
  taskDateInput.value = addDaysISO(todayISO(), 1);
});

clearScheduleButton.addEventListener('click', () => {
  taskDateInput.value = '';
  taskTimeInput.value = '';
});

clearDateFilterButton.addEventListener('click', () => {
  selectDate(null, false);
});

calendarPrev.addEventListener('click', () => {
  calendarMonth -= 1;
  if (calendarMonth < 0) {
    calendarMonth = 11;
    calendarYear -= 1;
  }
  renderCalendar();
});

calendarNext.addEventListener('click', () => {
  calendarMonth += 1;
  if (calendarMonth > 11) {
    calendarMonth = 0;
    calendarYear += 1;
  }
  renderCalendar();
});

calendarToday.addEventListener('click', () => {
  const today = new Date();
  calendarYear = today.getFullYear();
  calendarMonth = today.getMonth();
  selectDate(todayISO());
});

document.querySelector('#today-label').textContent = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'long', day: 'numeric', month: 'long',
}).format(new Date());

taskDateInput.value = todayISO();

(async function init() {
  const loggedIn = await ensureLoggedIn();
  if (!loggedIn) return;
  await loadTasks();
})();
