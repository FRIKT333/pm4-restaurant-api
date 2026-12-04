import { request } from './api.js';
import { demoDishes } from './demo-menu.js';

const get = (id) => document.getElementById(id);
const accountKey = 'salt-fire.account';
const cartKey = 'salt-fire.cart';
const integerFormat = new Intl.NumberFormat('ru-KZ');
const pluralRules = new Intl.PluralRules('ru');
const dateFormat = new Intl.DateTimeFormat('ru-KZ', { dateStyle: 'short', timeStyle: 'short' });
const statuses = { NEW: 'Новый', PREPARING: 'Готовится', COMPLETED: 'Завершён', CANCELLED: 'Отменён' };
const transitions = {
  NEW: [['PREPARING', 'В работу'], ['CANCELLED', 'Отменить']],
  PREPARING: [['COMPLETED', 'Завершить'], ['CANCELLED', 'Отменить']],
};
let session = readStorage(accountKey);
if (!session?.token || !session.user || !(session.expiresAt > Date.now())) session = null;
let cart = readCart(session?.user.id, true);
let categories = [];
let dishes = new Map();
let category = null;
let menuReady = false;
let menuRequest = 0;
let tables = [];
let authMode = 'login';
let pendingDish = null;
let placingOrder = false;
let editedDish = null;
let orderRequest = 0;
let toastTimer;

function readStorage(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}

function saveStorage(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Forms and the in-memory cart still work when browser storage is disabled.
  }
}

function readCart(userId, migrate = false) {
  if (!userId) return new Map();
  const key = `${cartKey}.${userId}`;
  let entries = readStorage(key);
  if (entries === null && migrate) {
    entries = readStorage(cartKey);
    if (Array.isArray(entries)) {
      saveStorage(key, entries);
      saveStorage(cartKey, null);
    }
  }
  return new Map(Array.isArray(entries) ? entries.filter((entry) =>
    Array.isArray(entry) && Number.isInteger(entry[0]) && entry[0] > 0 &&
    Number.isInteger(entry[1]) && entry[1] > 0 && entry[1] <= 2_147_483_647) : []);
}

function el(tag, className = '', value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function action(label, className, handler, ariaLabel = '') {
  const node = el('button', className, label);
  node.type = 'button';
  if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
  node.addEventListener('click', handler);
  return node;
}

function iconAction(icon, label, handler) {
  const node = action('', 'icon-button', handler, label);
  const glyph = el('span', `glyph glyph-${icon}`);
  glyph.setAttribute('aria-hidden', 'true');
  node.append(glyph);
  return node;
}

function message(id, value = '', kind = 'error') {
  const node = get(id);
  node.textContent = value;
  node.hidden = !value;
  node.dataset.kind = kind;
}

function notify(value) {
  clearTimeout(toastTimer);
  message('toast', value, 'success');
  toastTimer = setTimeout(() => message('toast'), 3200);
}

function updateAccount() {
  get('account-link').textContent = session?.user.name ?? 'Войти';
  get('orders-link').textContent = session?.user.role === 'admin' ? 'Заказы' : 'Мои заказы';
  get('orders-link').hidden = !session;
  get('admin-link').hidden = session?.user.role !== 'admin';
  get('cart-link').hidden = !session;
}

function setSession(value) {
  session = value;
  cart = readCart(session?.user.id);
  tables = [];
  saveStorage(accountKey, value);
  if (!session) get('cart-dialog').close();
  updateAccount();
  updateCartCount();
}

async function api(path, options = {}) {
  const token = session?.token;
  try {
    return await request(path, { ...options, token });
  } catch (error) {
    if (token && session?.token === token && ['INVALID_TOKEN', 'AUTH_REQUIRED'].includes(error.code)) {
      setSession(null);
      get('manage-dialog').close();
      get('edit-dialog').close();
      if (path === '/dishes' && !options.method) return request(path);
      throw new Error('Сеанс закончился. Войдите снова.');
    }
    throw error;
  }
}

function cents(value) {
  const [whole, fraction = '00'] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function money(amount) {
  const fraction = amount % 100n;
  return `${integerFormat.format(amount / 100n)}${fraction ? ',' + String(fraction).padStart(2, '0') : ''} ₸`;
}

function photoClass(dish) {
  const label = dish.category?.name?.toLowerCase() ?? '';
  if (/напит|кофе|чай/.test(label)) return 'photo-drink';
  if (/десерт|слад/.test(label)) return 'photo-dessert';
  if (/салат|овощ/.test(label + ' ' + dish.name.toLowerCase())) return 'photo-salad';
  return 'photo-hot';
}

function updateCartCount() {
  get('cart-count').textContent = [...cart.values()].reduce((total, quantity) => total + quantity, 0);
}

function changeQuantity(id, delta) {
  if (!session || placingOrder) return false;
  const quantity = (cart.get(id) ?? 0) + delta;
  if (quantity > 2_147_483_647 || (!cart.has(id) && cart.size === 100)) {
    notify('Достигнут предел позиций или порций в заказе.');
    return false;
  }
  if (quantity > 0) cart.set(id, quantity);
  else cart.delete(id);
  saveStorage(`${cartKey}.${session.user.id}`, [...cart]);
  updateCartCount();
  if (get('cart-dialog').open) renderCart();
  return true;
}

function addDish(dish) {
  if (!dish.isAvailable) return;
  if (!session) return openAuth(dish);
  if (changeQuantity(dish.id, 1)) notify(`${dish.name} — в корзине`);
}

function renderFilters() {
  const filters = get('category-filters');
  filters.replaceChildren(...[{ id: null, name: 'Все блюда' }, ...categories].map((entry) => {
    const control = action(entry.name, 'filter', () => {
      category = entry.id;
      for (const node of filters.children) node.setAttribute('aria-pressed', String(node === control));
      renderMenu();
    });
    control.setAttribute('aria-pressed', String(entry.id === category));
    return control;
  }));
}

function renderMenu() {
  if (!menuReady) return;
  const visible = [...dishes.values()].filter((dish) => dish.isAvailable);
  const query = get('menu-search').value.trim().toLowerCase();
  const found = visible.filter((dish) => (category === null || dish.categoryId === category) &&
    `${dish.name} ${dish.description}`.toLowerCase().includes(query));
  const count = get('menu-count');
  const word = { one: 'блюдо', few: 'блюда', many: 'блюд' }[pluralRules.select(found.length)] ?? 'блюд';
  count.textContent = `${found.length} ${word}`;
  message('menu-message', found.length ? '' : visible.length ? 'По этим условиям ничего не найдено.' : 'Меню пока пустое.');

  const groups = new Map();
  for (const dish of found) {
    if (!groups.has(dish.categoryId)) groups.set(dish.categoryId, []);
    groups.get(dish.categoryId).push(dish);
  }

  const template = get('dish-template');
  const renderDish = (dish) => {
    const card = template.content.cloneNode(true);
    card.querySelector('.dish-image').classList.add(photoClass(dish));
    const name = card.querySelector('.dish-name');
    name.textContent = dish.name;
    name.addEventListener('click', () => openDish(dish.id));
    card.querySelector('.dish-description').textContent = dish.description;
    card.querySelector('.dish-price').textContent = money(cents(dish.price));
    const add = card.querySelector('.add-dish');
    add.setAttribute('aria-label', `Добавить в корзину: ${dish.name}`);
    add.addEventListener('click', () => addDish(dish));
    return card;
  };
  const grid = get('dish-grid');
  grid.classList.toggle('single-group', groups.size === 1);
  grid.replaceChildren(...[...groups.values()].map((items) => {
    const group = el('section', 'menu-group');
    const title = el('h3', 'menu-group-title', items[0].category?.name ?? 'Блюда');
    const list = el('div', 'menu-items');
    list.append(...items.map(renderDish));
    group.append(title, list);
    return group;
  }));
}

async function loadMenu() {
  const id = ++menuRequest;
  const [groups, entries] = await Promise.all([api('/categories'), api('/dishes')]);
  if (id !== menuRequest) return;
  categories = groups;
  dishes = new Map(entries.map((dish) => [dish.id, dish]));
  if (!categories.some((entry) => entry.id === category)) category = null;
  menuReady = true;
  renderFilters();
  renderMenu();
  if (get('cart-dialog').open) renderCart();
}

async function refreshMenu() {
  try {
    await loadMenu();
  } catch (error) {
    if (menuReady) notify(error.message);
    else {
      message('menu-message', error.message);
      get('menu-message').append(action('Повторить', 'button button-outline', refreshMenu));
    }
  }
}

async function openDish(id) {
  const dialog = get('dish-dialog');
  const details = get('dish-details');
  get('dish-title').textContent = dishes.get(id)?.name ?? 'Блюдо';
  details.replaceChildren(el('p', 'muted', 'Загружаем блюдо…'));
  dialog.showModal();
  try {
    const dish = await api(`/dishes/${id}`);
    if (!dialog.open) return;
    get('dish-title').textContent = dish.name;
    const photo = el('div', `dish-image ${photoClass(dish)}`);
    photo.setAttribute('aria-hidden', 'true');
    details.replaceChildren(photo, el('p', 'dish-category', dish.category?.name ?? ''),
      el('p', 'dish-description', dish.description), el('strong', 'dish-price', money(cents(dish.price))));
    if (dish.isAvailable) details.append(el('br'), action('Добавить в корзину', 'button button-primary', () => {
      dialog.close();
      addDish(dish);
    }));
  } catch (error) {
    details.replaceChildren(el('p', 'form-message', error.message));
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === 'register';
  get('auth-title').textContent = register ? 'Регистрация' : 'Вход';
  get('auth-submit').textContent = register ? 'Зарегистрироваться' : 'Войти';
  get('auth-switch').textContent = register ? 'Уже есть аккаунт' : 'Создать аккаунт';
  get('name-field').hidden = !register;
  get('auth-name').required = register;
  get('auth-password').autocomplete = register ? 'new-password' : 'current-password';
  const hint = get('auth-dish-hint');
  hint.hidden = !pendingDish;
  hint.textContent = pendingDish
    ? `${register ? 'Создайте аккаунт' : 'Войдите'}, чтобы добавить «${pendingDish.name}» в корзину.`
    : '';
  message('auth-message');
}

function openAuth(dish = null) {
  pendingDish = dish;
  get('auth-form').reset();
  setAuthMode(dish ? 'register' : 'login');
  get('auth-dialog').showModal();
}

async function submitAuth(event) {
  event.preventDefault();
  const submit = get('auth-submit');
  const toggle = get('auth-switch');
  if (submit.disabled) return;
  const values = new FormData(event.currentTarget);
  const credentials = { email: values.get('email').trim(), password: values.get('password') };
  const mode = authMode;
  const requestedDish = pendingDish;
  let registered = false;
  submit.disabled = toggle.disabled = true;
  message('auth-message');
  try {
    if (mode === 'register') {
      await request('/auth/register', { method: 'POST', body: { ...credentials, name: values.get('name').trim() } });
      registered = true;
    }
    const data = await request('/auth/login', { method: 'POST', body: credentials });
    setSession({ user: data.user, token: data.accessToken, expiresAt: Date.now() + data.expiresIn * 1000 });
    get('auth-dialog').close();
    get('auth-form').reset();
    notify(`Вы вошли как ${data.user.name}`);
    await refreshMenu();
    pendingDish = null;
    if (requestedDish) {
      const dish = dishes.get(requestedDish.id);
      if (dish?.isAvailable) {
        addDish(dish);
        await openCart();
      } else {
        notify('Выбранное блюдо больше недоступно.');
      }
    }
  } catch (error) {
    if (registered) {
      setAuthMode('login');
      get('auth-password').value = '';
      get('auth-password').focus();
      message('auth-message', 'Аккаунт создан. Войдите с этим email.', 'success');
    } else {
      message('auth-message', error.message);
    }
  } finally {
    submit.disabled = toggle.disabled = false;
  }
}

function cartRow(id, quantity, dish) {
  const label = dish?.name ?? `Блюдо №${id}`;
  const row = el('div', 'cart-item');
  const info = el('div');
  info.append(el('h3', '', label), el('p', 'cart-meta',
    dish?.isAvailable ? money(cents(dish.price) * BigInt(quantity)) : 'Сейчас недоступно'));
  const actions = el('div', 'cart-quantity');
  const less = iconAction('minus', `Уменьшить количество: ${label}`, () => changeQuantity(id, -1));
  const more = iconAction('plus', `Увеличить количество: ${label}`, () => changeQuantity(id, 1));
  less.disabled = placingOrder;
  more.disabled = placingOrder || !dish?.isAvailable;
  actions.append(less, el('span', '', quantity), more);
  row.append(info, actions);
  return row;
}

function renderCart() {
  let total = 0n;
  let unavailable = false;
  const rows = [...cart].map(([id, quantity]) => {
    const dish = dishes.get(id);
    if (dish?.isAvailable) total += cents(dish.price) * BigInt(quantity);
    else unavailable = true;
    return cartRow(id, quantity, dish);
  });
  get('cart-items').replaceChildren(...(rows.length ? rows : [el('p', 'muted', 'Добавьте блюда из меню.')]));
  get('order-form').hidden = !rows.length;
  get('cart-total').textContent = money(total);
  get('table-field').hidden = !session || !cart.size;
  const select = get('table-select');
  const selected = select.value;
  select.disabled = !session || !cart.size || placingOrder;
  select.replaceChildren(new Option('Выберите столик', ''), ...tables.map((table) =>
    new Option(`Столик №${table.number} · мест: ${table.seats}`, table.id)));
  if (tables.some((table) => String(table.id) === selected)) select.value = selected;
  const submit = get('order-submit');
  submit.disabled = !session || placingOrder || !cart.size || unavailable || !tables.length;
}

async function openCart() {
  if (!session) return;
  message('order-message');
  renderCart();
  get('cart-dialog').showModal();
  const token = session.token;
  try {
    const availableTables = await api('/tables');
    if (session?.token !== token) return;
    tables = availableTables;
    renderCart();
    if (!tables.length) message('order-message', 'Столики пока недоступны.');
  } catch (error) {
    if (get('cart-dialog').open) message('order-message', error.message);
    else notify(error.message);
  }
}

async function submitOrder(event) {
  event.preventDefault();
  if (!session || placingOrder || !cart.size || get('order-submit').disabled) return;
  const tableId = Number(get('table-select').value);
  if (!tableId) return;
  const items = [...cart].map(([dishId, quantity]) => ({ dishId, quantity }));
  placingOrder = true;
  message('order-message');
  renderCart();
  try {
    const order = await api('/orders', { method: 'POST', body: { tableId, items } });
    cart.clear();
    saveStorage(`${cartKey}.${session.user.id}`, []);
    updateCartCount();
    get('cart-dialog').close();
    notify(`Заказ №${order.id} оформлен`);
    openOrders(order.id);
  } catch (error) {
    if (error.code === 'DISH_NOT_AVAILABLE') await refreshMenu();
    if (get('cart-dialog').open) message('order-message', error.message);
    else notify(error.message);
  } finally {
    placingOrder = false;
    renderCart();
  }
}

function renderOrderDetails(target, order, badge) {
  const positions = el('ul');
  for (const item of order.items) {
    const total = money(cents(item.unitPrice) * BigInt(item.quantity));
    positions.append(el('li', '', `${item.dish?.name ?? `Блюдо №${item.dishId}`} × ${item.quantity} · ${total}`));
  }
  target.replaceChildren(positions);
  badge.textContent = statuses[order.status] ?? order.status;
  if (session?.user.role !== 'admin' || !transitions[order.status]) return;
  const actions = el('div', 'row-actions');
  const feedback = el('p', 'form-message');
  feedback.setAttribute('aria-live', 'polite');
  feedback.hidden = true;
  for (const [status, label] of transitions[order.status]) {
    actions.append(action(label, 'button button-outline', async () => {
      const controls = [...actions.querySelectorAll('button')];
      controls.forEach((button) => { button.disabled = true; });
      feedback.hidden = true;
      try {
        const updated = await api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status } });
        renderOrderDetails(target, updated, badge);
      } catch (error) {
        feedback.hidden = false;
        feedback.textContent = error.message;
        controls.forEach((button) => { button.disabled = false; });
      }
    }));
  }
  target.append(actions, feedback);
}

function orderCard(order, selectedId) {
  const card = el('article', 'order-card');
  const header = el('div', 'order-heading');
  const description = el('div');
  description.append(el('h3', '', `Заказ №${order.id}`), el('p', 'order-meta',
    `Столик №${order.table.number} · ${dateFormat.format(new Date(order.createdAt))}`));
  const status = el('div');
  const badge = el('div', 'order-state', statuses[order.status] ?? order.status);
  status.append(badge, el('strong', '', money(cents(order.total))));
  header.append(description, status);
  const body = el('div', 'order-body');
  const details = el('div', 'order-body');
  details.hidden = true;
  const toggle = action('Состав заказа', 'button button-outline', async () => {
    details.hidden = !details.hidden;
    toggle.setAttribute('aria-expanded', String(!details.hidden));
    if (details.hidden) return;
    toggle.disabled = true;
    details.replaceChildren(el('p', 'muted', 'Загружаем…'));
    try {
      renderOrderDetails(details, await api(`/orders/${order.id}`), badge);
    } catch (error) {
      details.replaceChildren(el('p', 'form-message', error.message));
    } finally {
      toggle.disabled = false;
    }
  });
  toggle.setAttribute('aria-expanded', 'false');
  body.append(toggle, details);
  card.append(header, body);
  if (order.id === selectedId) toggle.click();
  return card;
}

async function openOrders(selectedId) {
  if (!session) return openAuth();
  const id = ++orderRequest;
  const list = get('orders-list');
  get('orders-title').textContent = session.user.role === 'admin' ? 'Все заказы' : 'Мои заказы';
  list.replaceChildren(el('p', 'muted', 'Загружаем заказы…'));
  get('orders-dialog').showModal();
  try {
    const orders = await api('/orders');
    if (id !== orderRequest) return;
    list.replaceChildren(...(orders.length ? orders.map((order) => orderCard(order, selectedId))
      : [el('p', 'muted', 'Заказов пока нет.')]));
  } catch (error) {
    if (id === orderRequest) list.replaceChildren(el('p', 'form-message', error.message));
  }
}

async function updateManagement() {
  await loadMenu();
  renderManage();
}

function manageRow(dish) {
  const row = el('article', 'manage-row');
  const description = el('div');
  description.append(el('h3', '', dish.name), el('p', 'manage-meta',
    `${dish.category?.name ?? ''} · ${money(cents(dish.price))}${dish.isAvailable ? '' : ' · Скрыто'}`));
  const controls = el('div', 'row-actions');
  const edit = action('Изменить', 'button button-outline', () => openEdit(dish));
  const remove = action('Удалить', 'button button-outline', async () => {
    if (!window.confirm(`Удалить блюдо «${dish.name}»?`)) return;
    edit.disabled = remove.disabled = true;
    message('manage-message');
    try {
      await api(`/dishes/${dish.id}`, { method: 'DELETE' });
      await updateManagement();
      message('manage-message', 'Блюдо удалено.', 'success');
    } catch (error) {
      message('manage-message', error.message);
    } finally {
      edit.disabled = remove.disabled = false;
    }
  });
  controls.append(edit, remove);
  row.append(description, controls);
  return row;
}

function renderManage() {
  const container = get('manage-list');
  if (dishes.size) {
    container.replaceChildren(...[...dishes.values()].map(manageRow));
    return;
  }
  const demo = action('Добавить примеры блюд', 'button button-outline', async () => {
    demo.disabled = true;
    message('manage-message');
    try {
      const existing = new Set((await api('/dishes')).map((dish) => dish.name));
      const ids = new Map(categories.map((entry) => [entry.name, entry.id]));
      for (const { category: group, ...dish } of demoDishes) {
        if (ids.has(group) && !existing.has(dish.name)) {
          await api('/dishes', { method: 'POST', body: { ...dish, categoryId: ids.get(group) } });
        }
      }
      await updateManagement();
    } catch (error) {
      await refreshMenu();
      renderManage();
      message('manage-message', error.message);
    } finally {
      demo.disabled = false;
    }
  });
  container.replaceChildren(el('p', 'muted', 'В меню пока нет блюд.'), demo);
}

async function openManage() {
  if (session?.user.role !== 'admin') return;
  message('manage-message');
  get('manage-list').replaceChildren(el('p', 'muted', 'Загружаем меню…'));
  get('manage-dialog').showModal();
  try {
    await updateManagement();
  } catch (error) {
    get('manage-list').replaceChildren();
    message('manage-message', error.message);
  }
}

function openEdit(dish) {
  if (session?.user.role !== 'admin') return;
  editedDish = dish?.id ?? null;
  get('edit-title').textContent = dish ? 'Изменить блюдо' : 'Новое блюдо';
  const fields = get('edit-form').elements;
  fields.namedItem('name').value = dish?.name ?? '';
  fields.namedItem('description').value = dish?.description ?? '';
  fields.namedItem('category').replaceChildren(...categories.map((entry) => new Option(entry.name, entry.id)));
  if (dish) fields.namedItem('category').value = dish.categoryId;
  fields.namedItem('price').value = dish?.price ?? '';
  fields.namedItem('available').checked = dish?.isAvailable ?? true;
  message('edit-message');
  get('edit-dialog').showModal();
}

async function saveDish(event) {
  event.preventDefault();
  const submit = get('edit-form').querySelector('[type="submit"]');
  if (submit.disabled) return;
  const form = new FormData(event.currentTarget);
  const price = form.get('price').trim().replace(',', '.');
  const parts = /^(0|[1-9]\d{0,7})(?:\.(\d{1,2}))?$/.exec(price);
  if (!parts || Number(price) <= 0) {
    message('edit-message', 'Введите цену больше нуля, до двух цифр после запятой.');
    return;
  }
  const fields = {
    name: form.get('name').trim(),
    description: form.get('description').trim(),
    categoryId: Number(form.get('category')),
    price: `${parts[1]}.${(parts[2] ?? '').padEnd(2, '0')}`,
    isAvailable: form.has('available'),
  };
  const id = editedDish;
  submit.disabled = true;
  message('edit-message');
  try {
    await api(id ? `/dishes/${id}` : '/dishes', { method: id ? 'PATCH' : 'POST', body: fields });
    get('edit-dialog').close();
    message('manage-message', 'Блюдо сохранено.', 'success');
    await updateManagement();
  } catch (error) {
    message(get('edit-dialog').open ? 'edit-message' : 'manage-message', error.message);
  } finally {
    submit.disabled = false;
  }
}

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
get('menu-search').addEventListener('input', renderMenu);
get('account-link').addEventListener('click', () => {
  if (!session) return openAuth();
  get('account-title').textContent = session.user.name;
  get('account-email').textContent = session.user.email;
  get('account-dialog').showModal();
});
get('logout').addEventListener('click', () => {
  setSession(null);
  get('account-dialog').close();
  refreshMenu();
});
get('cart-link').addEventListener('click', openCart);
get('auth-switch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
get('auth-form').addEventListener('submit', submitAuth);
get('order-form').addEventListener('submit', submitOrder);
get('orders-link').addEventListener('click', () => openOrders());
get('admin-link').addEventListener('click', openManage);
get('new-dish').addEventListener('click', () => openEdit());
get('all-orders').addEventListener('click', () => openOrders());
get('edit-form').addEventListener('submit', saveDish);
updateAccount();
updateCartCount();
refreshMenu();
