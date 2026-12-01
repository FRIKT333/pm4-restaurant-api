import assert from 'node:assert/strict';
import test from 'node:test';
import { readServerConfig } from '../src/config/server.js';
import { formatTotal } from '../src/services/money.js';
import { previousStatuses } from '../src/services/order-status.js';
import { hashPassword, verifyPassword } from '../src/services/password.js';

test('цена хранится с точностью до тиына', () => {
  const items = [
    { unitPrice: { toFixed: () => '0.10' }, quantity: 3 },
    { unitPrice: { toFixed: () => '2200.85' }, quantity: 2 },
  ];
  assert.equal(formatTotal(items), '4402.00');
  assert.equal(formatTotal([]), '0.00');
});

test('сумма остаётся точной за пределами Number.MAX_SAFE_INTEGER', () => {
  const items = [{ unitPrice: { toFixed: () => '99999999.99' }, quantity: 2_147_483_647 }];
  assert.equal(formatTotal(items), '214748364678525163.53');
});

test('заказ проходит только разрешённые переходы', () => {
  assert.deepEqual(previousStatuses('PREPARING'), ['NEW']);
  assert.deepEqual(previousStatuses('COMPLETED'), ['PREPARING']);
  assert.deepEqual(previousStatuses('CANCELLED'), ['NEW', 'PREPARING']);
  assert.deepEqual(previousStatuses('NEW'), []);
});

test('хеш пароля использует случайную соль', async () => {
  const password = 'Пароль для проверки';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('Другой пароль', first), false);
  assert.equal(await verifyPassword(password, 'broken-hash'), false);
});

test('сервер проверяет порт и секрет подписи JWT', () => {
  const secret = 'a'.repeat(32);
  assert.deepEqual(readServerConfig({ JWT_SECRET: secret }), { port: 3000, jwtSecret: secret });
  assert.throws(() => readServerConfig({ JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => readServerConfig({ PORT: '65536', JWT_SECRET: secret }), /PORT/);
});
