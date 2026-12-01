import { issueToken } from '../middleware/auth.js';

export function createAuthController(accounts, secret) {
  return {
    async register(req, res) {
      const user = await accounts.register(req.validated.body);
      res.status(201).json({ user });
    },

    async login(req, res) {
      const user = await accounts.login(req.validated.body);
      res.json({ user, accessToken: issueToken(user.id, secret), tokenType: 'Bearer', expiresIn: 3600 });
    },
  };
}
