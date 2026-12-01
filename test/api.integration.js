import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/config/database.js';
import { hashPassword } from '../src/services/password.js';
import { request } from './request.js';

test('регистрация, роли, CRUD и заказ на PostgreSQL', async (context) => {
  const testUrl = process.env.TEST_DATABASE_URL;
  assert.ok(testUrl, 'Укажи TEST_DATABASE_URL отдельной базы с применённой миграцией.');

  const database = createDatabase(testUrl);
  const runId = randomUUID();
  const password = 'test-password-value';
  const adminEmail = 'admin-' + runId + '@example.test';
  const buyerEmail = 'buyer-' + runId + '@example.test';
  const otherEmail = 'other-' + runId + '@example.test';
  const emails = [adminEmail, buyerEmail, otherEmail];
  const app = createApp(database, 'test-secret-used-only-by-integration-test');
  let categoryId;
  let tableId;

  context.after(async () => {
    try {
      await database.$transaction(async (transaction) => {
        await transaction.order.deleteMany({ where: { user: { email: { in: emails } } } });
        if (categoryId !== undefined) {
          await transaction.dish.deleteMany({ where: { categoryId } });
          await transaction.category.delete({ where: { id: categoryId } });
        }
        if (tableId !== undefined) {
          await transaction.restaurantTable.delete({ where: { id: tableId } });
        }
        await transaction.user.deleteMany({ where: { email: { in: emails } } });
      });
    } finally {
      await database.$disconnect();
    }
  });

  await database.user.create({
    data: { name: 'Администратор', email: adminEmail, passwordHash: await hashPassword(password), role: 'admin' },
  });
  const category = await database.category.create({ data: { name: 'Тест ' + runId } });
  categoryId = category.id;
  const table = await database.restaurantTable.create({
    data: { number: Number.parseInt(runId.slice(0, 7), 16) + 1000, seats: 4 },
  });
  tableId = table.id;

  for (const email of [buyerEmail, otherEmail]) {
    const registration = await request(app, 'POST', '/api/auth/register', { body: { name: 'Гость', email, password } });
    assert.equal(registration.status, 201);
    assert.equal(registration.body.user.role, 'user');
    assert.equal('passwordHash' in registration.body.user, false);
  }
  const duplicate = await request(app, 'POST', '/api/auth/register', { body: { name: 'Гость', email: buyerEmail, password } });
  assert.equal(duplicate.status, 409);

  async function login(email) {
    const result = await request(app, 'POST', '/api/auth/login', { body: { email, password } });
    assert.equal(result.status, 200);
    assert.equal('passwordHash' in result.body.user, false);
    return result.body.accessToken;
  }

  const admin = await login(adminEmail);
  const buyer = await login(buyerEmail);
  const other = await login(otherEmail);
  const menu = '/api/dishes';
  const orders = '/api/orders';
  const dish = { name: 'Тестовое блюдо', description: 'Описание', categoryId, price: '1200.50' };

  const tables = await request(app, 'GET', '/api/tables', { token: buyer });
  assert.ok(tables.body.some(({ id }) => id === tableId));
  const categories = await request(app, 'GET', '/api/categories');
  assert.ok(categories.body.some(({ id }) => id === categoryId));
  assert.equal((await request(app, 'POST', menu, { body: dish })).status, 401);
  assert.equal((await request(app, 'POST', menu, { token: buyer, body: dish })).status, 403);

  const leftover = await request(app, 'POST', menu, { token: admin, body: { ...dish, isAvailable: false } });
  assert.equal(leftover.status, 201);
  const hiddenPath = menu + '/' + leftover.body.id;
  assert.equal((await request(app, 'GET', hiddenPath)).status, 404);
  assert.equal((await request(app, 'GET', hiddenPath, { token: admin })).status, 200);
  assert.equal((await request(app, 'DELETE', hiddenPath, { token: admin })).status, 200);

  const created = await request(app, 'POST', menu, { token: admin, body: dish });
  assert.equal(created.status, 201);
  const dishId = created.body.id;
  const dishPath = menu + '/' + dishId;
  const listed = await request(app, 'GET', menu);
  assert.ok(listed.body.some(({ id }) => id === dishId));
  assert.equal((await request(app, 'GET', dishPath)).body.category.id, categoryId);

  const emptyOrder = await request(app, 'POST', orders, { token: buyer, body: { tableId, items: [{ dishId, quantity: 0 }] } });
  assert.equal(emptyOrder.status, 400);
  const order = await request(app, 'POST', orders, { token: buyer, body: { tableId, items: [{ dishId, quantity: 2 }] } });
  assert.equal(order.status, 201);
  const orderPath = orders + '/' + order.body.id;
  assert.equal(order.body.table.id, tableId);
  assert.equal(order.body.total, '2401.00');
  assert.equal(order.body.status, 'NEW');

  const changed = await request(app, 'PATCH', dishPath, { token: admin, body: { price: '1300.00' } });
  assert.equal(changed.body.price, '1300.00');
  assert.equal((await request(app, 'GET', orderPath, { token: buyer })).body.total, '2401.00');
  assert.equal((await request(app, 'GET', orderPath, { token: other })).status, 404);
  assert.equal((await request(app, 'GET', orderPath, { token: admin })).status, 200);
  const ownOrders = await request(app, 'GET', orders, { token: buyer });
  assert.ok(ownOrders.body.some(({ id }) => id === order.body.id));
  const otherOrders = await request(app, 'GET', orders, { token: other });
  assert.deepEqual(otherOrders.body, []);
  const conflict = await request(app, 'DELETE', dishPath, { token: admin });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'RELATED_RECORDS');

  const statusPath = orderPath + '/status';
  assert.equal((await request(app, 'PATCH', statusPath, { token: buyer, body: { status: 'PREPARING' } })).status, 403);
  assert.equal((await request(app, 'PATCH', statusPath, { token: admin, body: { status: 'COMPLETED' } })).status, 409);
  assert.equal((await request(app, 'PATCH', statusPath, { token: admin, body: { status: 'PREPARING' } })).body.status, 'PREPARING');
  assert.equal((await request(app, 'PATCH', statusPath, { token: admin, body: { status: 'COMPLETED' } })).body.status, 'COMPLETED');
});
