import { Router } from 'express';
import { createAuthController } from '../controllers/auth.js';
import { createMenuController } from '../controllers/menu.js';
import { createOrderController } from '../controllers/orders.js';
import { loadUser, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createAccountService } from '../services/accounts.js';
import { createMenuService } from '../services/menu.js';
import { createOrderService } from '../services/orders.js';
import {
  changeStatusInput,
  createDishInput,
  createOrderInput,
  idInput,
  loginInput,
  registerInput,
  updateDishInput,
} from '../http/schemas.js';

export function createApiRouter(database, secret) {
  const router = Router();
  const requireAuth = loadUser(database, secret);
  const optionalAuth = loadUser(database, secret, false);
  const requireAdmin = requireRole('admin');
  const validateId = validate(idInput, 'params');
  const auth = createAuthController(createAccountService(database), secret);
  const menu = createMenuController(createMenuService(database));
  const orders = createOrderController(createOrderService(database));

  router.post('/auth/register', validate(registerInput), auth.register);
  router.post('/auth/login', validate(loginInput), auth.login);
  router.get('/categories', menu.listCategories);
  router.get('/dishes', optionalAuth, menu.listDishes);
  router.get('/dishes/:id', optionalAuth, validateId, menu.getDish);
  router.post('/dishes', requireAuth, requireAdmin, validate(createDishInput), menu.createDish);
  router.patch('/dishes/:id', requireAuth, requireAdmin, validateId, validate(updateDishInput), menu.updateDish);
  router.delete('/dishes/:id', requireAuth, requireAdmin, validateId, menu.deleteDish);
  router.get('/tables', requireAuth, menu.listTables);
  router.post('/orders', requireAuth, validate(createOrderInput), orders.createOrder);
  router.get('/orders', requireAuth, orders.listOrders);
  router.get('/orders/:id', requireAuth, validateId, orders.getOrder);
  router.patch('/orders/:id/status', requireAuth, requireAdmin, validateId, validate(changeStatusInput), orders.changeStatus);

  return router;
}
