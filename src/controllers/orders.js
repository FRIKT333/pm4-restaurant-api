export function createOrderController(orders) {
  return {
    async createOrder(req, res) {
      res.status(201).json(await orders.createOrder(req.validated.body, req.user.id));
    },
    async listOrders(req, res) {
      res.json(await orders.listOrders(req.user));
    },
    async getOrder(req, res) {
      res.json(await orders.getOrder(req.validated.params.id, req.user));
    },
    async changeStatus(req, res) {
      res.json(await orders.changeStatus(req.validated.params.id, req.validated.body.status));
    },
  };
}
