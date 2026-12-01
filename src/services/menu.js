import { ApiError } from '../http/api-error.js';

const includeCategory = { category: true };

function formatDish(dish) {
  return { ...dish, price: dish.price.toFixed(2) };
}

export function createMenuService(database) {
  async function ensureCategory(categoryId) {
    if (!await database.category.findUnique({ where: { id: categoryId }, select: { id: true } })) {
      throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Категория не найдена.');
    }
  }

  return {
    listCategories() {
      return database.category.findMany({ orderBy: { name: 'asc' } });
    },

    listTables() {
      return database.restaurantTable.findMany({ orderBy: { number: 'asc' } });
    },

    async listDishes(isAdmin) {
      const dishes = await database.dish.findMany({
        where: isAdmin ? {} : { isAvailable: true },
        orderBy: { id: 'asc' },
        include: includeCategory,
      });
      return dishes.map(formatDish);
    },

    async getDish(id, isAdmin) {
      const dish = await database.dish.findFirst({
        where: isAdmin ? { id } : { id, isAvailable: true },
        include: includeCategory,
      });
      if (!dish) {
        throw new ApiError(404, 'DISH_NOT_FOUND', 'Блюдо не найдено.');
      }
      return formatDish(dish);
    },

    async createDish(data) {
      await ensureCategory(data.categoryId);
      const dish = await database.dish.create({ data, include: includeCategory });
      return formatDish(dish);
    },

    async updateDish(id, data) {
      if (data.categoryId !== undefined) {
        await ensureCategory(data.categoryId);
      }
      const dish = await database.dish.update({ where: { id }, data, include: includeCategory });
      return formatDish(dish);
    },

    async deleteDish(id) {
      await database.dish.delete({ where: { id } });
      return { id, deleted: true };
    },
  };
}
