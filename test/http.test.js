import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { issueToken } from '../src/middleware/auth.js';
import { request } from './request.js';

const secret = 'test-secret-used-only-by-node-tests';
const userToken = issueToken(1, secret);

test('гость получает категории, а защищённый маршрут отвечает 401', async () => {
  const categories = [{ id: 1, name: 'Горячие блюда' }];
  const app = createApp({ category: { findMany: async () => categories } }, secret);
  const result = await request(app, 'GET', '/api/categories');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, categories);

  const forbidden = await request(app, 'GET', '/api/tables');
  assert.equal(forbidden.status, 401);
  assert.equal(forbidden.headers['www-authenticate'], 'Bearer');
});

test('JWT проверяется до обращения к базе данных', async () => {
  const app = createApp({}, secret);
  const result = await request(app, 'GET', '/api/orders', { token: 'invalid' });
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'INVALID_TOKEN');
});

test('пользователь получает 403 на административном маршруте', async () => {
  const app = createApp({ user: { findUnique: async () => ({ id: 1, role: 'user' }) } }, secret);
  const result = await request(app, 'POST', '/api/dishes', { token: userToken, body: {} });
  assert.equal(result.status, 403);
});

test('сервер отклоняет передачу роли при регистрации и чужого владельца при заказе', async () => {
  const app = createApp({ user: { findUnique: async () => ({ id: 1, role: 'user' }) } }, secret);
  const registration = await request(app, 'POST', '/api/auth/register', {
    body: { name: 'Роман', email: 'user@example.test', password: 'test-password', role: 'admin' },
  });
  assert.equal(registration.status, 400);
  assert.equal(registration.body.error.code, 'VALIDATION_ERROR');

  const order = await request(app, 'POST', '/api/orders', {
    token: userToken,
    body: { tableId: 1, userId: 2, items: [{ dishId: 1, quantity: 1 }] },
  });
  assert.equal(order.status, 400);
});

test('ошибки JSON, типа содержимого и отсутствующего маршрута содержат код', async () => {
  const app = createApp({}, secret);
  const invalid = await request(app, 'POST', '/api/auth/login', { rawBody: '{"broken":' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'INVALID_JSON');

  const media = await request(app, 'POST', '/api/auth/login', { rawBody: 'x', contentType: 'text/plain' });
  assert.equal(media.status, 415);
  assert.equal(media.body.error.code, 'JSON_REQUIRED');

  const missing = await request(app, 'GET', '/api/no-such-route');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');
});

test('при оформлении заказа сервер сохраняет цены из меню и ID подтверждённого пользователя', async () => {
  const unitPrice = { toFixed: () => '1250.40' };
  const database = {
    user: { findUnique: async () => ({ id: 1, role: 'user' }) },
    async $transaction(callback, options) {
      assert.deepEqual(options, { isolationLevel: 'Serializable' });
      return callback(this);
    },
    restaurantTable: { findUnique: async () => ({ id: 1 }) },
    dish: { findMany: async () => [{ id: 2, price: unitPrice }, { id: 3, price: unitPrice }] },
    order: {
      async create({ data, include }) {
        assert.equal(data.userId, 1);
        assert.equal(data.tableId, 1);
        assert.deepEqual(data.items.create, [
          { dishId: 2, quantity: 2, unitPrice },
          { dishId: 3, quantity: 1, unitPrice },
        ]);
        assert.equal(include.table, true);
        return {
          id: 1, userId: data.userId, tableId: data.tableId, status: 'NEW',
          table: { id: 1, number: 1, seats: 2 },
          items: data.items.create,
        };
      },
    },
  };
  const app = createApp(database, secret);
  const result = await request(app, 'POST', '/api/orders', {
    token: userToken,
    body: { tableId: 1, items: [{ dishId: 2, quantity: 2 }, { dishId: 3, quantity: 1 }] },
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.total, '3751.20');
  assert.equal(result.body.items[0].unitPrice, '1250.40');
});

test('администратор получает 409, если внешние ключи блокируют удаление блюда', async () => {
  const adminToken = issueToken(2, secret);
  const app = createApp({
    user: { findUnique: async () => ({ id: 2, role: 'admin' }) },
    dish: {
      async delete({ where }) {
        assert.deepEqual(where, { id: 5 });
        throw Object.assign(new Error('foreign key constraint'), { code: 'P2003' });
      },
    },
  }, secret);
  const result = await request(app, 'DELETE', '/api/dishes/5', { token: adminToken });
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, 'RELATED_RECORDS');
});

test('чтение заказа ограничено запросом по владельцу', async () => {
  const app = createApp({
    user: { findUnique: async () => ({ id: 1, role: 'user' }) },
    order: {
      async findFirst({ where }) {
        assert.deepEqual(where, { id: 5, userId: 1 });
        return null;
      },
    },
  }, secret);
  const result = await request(app, 'GET', '/api/orders/5', { token: userToken });
  assert.equal(result.status, 404);
  assert.equal(result.body.error.code, 'ORDER_NOT_FOUND');
});
