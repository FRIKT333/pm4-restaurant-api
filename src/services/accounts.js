import { ApiError } from '../http/api-error.js';
import { hashPassword, verifyPassword } from './password.js';

const publicUser = { id: true, name: true, email: true, role: true };
const dummyHash = ['0'.repeat(32), '0'.repeat(128)].join(':');

export function createAccountService(database) {
  return {
    async register({ name, email, password }) {
      const passwordHash = await hashPassword(password);
      return database.user.create({
        data: { name, email, passwordHash },
        select: publicUser,
      });
    },

    async login({ email, password }) {
      const user = await database.user.findUnique({
        where: { email },
        select: { ...publicUser, passwordHash: true },
      });
      const valid = await verifyPassword(password, user?.passwordHash ?? dummyHash);
      if (!user || !valid) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Неверный email или пароль.');
      }

      const { id, name, role } = user;
      return { id, name, email: user.email, role };
    },
  };
}
