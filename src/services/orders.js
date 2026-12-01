import { ApiError } from '../http/api-error.js';
import { formatTotal } from './money.js';
import { previousStatuses } from './order-status.js';

const includeDetails = {
  table: true,
  items: {
    orderBy: { id: 'asc' },
    include: { dish: { select: { name: true } } },
  },
};

function formatOrder(order) {
  return {
    ...order,
    items: order.items.map((item) => ({ ...item, unitPrice: item.unitPrice.toFixed(2) })),
    total: formatTotal(order.items),
  };
}

function visibleTo(user) {
  return user.role === 'admin' ? {} : { userId: user.id };
}

function orderNotFound() {
  return new ApiError(404, 'ORDER_NOT_FOUND', 'Заказ не найден.');
}

export function createOrderService(database) {
  return {
    async createOrder({ tableId, items }, userId) {
      const order = await database.$transaction(async (transaction) => {
        const table = await transaction.restaurantTable.findUnique({
          where: { id: tableId },
          select: { id: true },
        });
        if (!table) {
          throw new ApiError(404, 'TABLE_NOT_FOUND', 'Столик не найден.');
        }

        const dishes = await transaction.dish.findMany({
          where: { id: { in: items.map((item) => item.dishId) }, isAvailable: true },
          select: { id: true, price: true },
        });
        const prices = new Map(dishes.map((dish) => [dish.id, dish.price]));
        if (prices.size !== items.length) {
          throw new ApiError(404, 'DISH_NOT_AVAILABLE', 'Одно или несколько блюд недоступны.');
        }

        return transaction.order.create({
          data: {
            userId,
            tableId,
            items: {
              create: items.map(({ dishId, quantity }) => ({
                dishId,
                quantity,
                unitPrice: prices.get(dishId),
              })),
            },
          },
          include: includeDetails,
        });
      }, { isolationLevel: 'Serializable' });

      return formatOrder(order);
    },

    async listOrders(user) {
      const orders = await database.order.findMany({
        where: visibleTo(user),
        orderBy: { id: 'desc' },
        include: includeDetails,
      });
      return orders.map(formatOrder);
    },

    async getOrder(id, user) {
      const order = await database.order.findFirst({
        where: { id, ...visibleTo(user) },
        include: includeDetails,
      });
      if (!order) {
        throw orderNotFound();
      }
      return formatOrder(order);
    },

    async changeStatus(id, status) {
      return database.$transaction(async (transaction) => {
        const updated = await transaction.order.updateMany({
          where: { id, status: { in: previousStatuses(status) } },
          data: { status },
        });
        const order = await transaction.order.findUnique({ where: { id }, include: includeDetails });
        if (!order) {
          throw orderNotFound();
        }
        if (updated.count === 0) {
          throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'Этот переход статуса недоступен.');
        }
        return formatOrder(order);
      });
    },
  };
}
