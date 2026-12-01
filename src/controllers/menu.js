export function createMenuController(menu) {
  return {
    async listCategories(req, res) {
      res.json(await menu.listCategories());
    },
    async listTables(req, res) {
      res.json(await menu.listTables());
    },
    async listDishes(req, res) {
      res.json(await menu.listDishes(req.user?.role === 'admin'));
    },
    async getDish(req, res) {
      res.json(await menu.getDish(req.validated.params.id, req.user?.role === 'admin'));
    },
    async createDish(req, res) {
      res.status(201).json(await menu.createDish(req.validated.body));
    },
    async updateDish(req, res) {
      res.json(await menu.updateDish(req.validated.params.id, req.validated.body));
    },
    async deleteDish(req, res) {
      res.json(await menu.deleteDish(req.validated.params.id));
    },
  };
}
