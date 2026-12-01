import jwt from 'jsonwebtoken';
import { ApiError } from '../http/api-error.js';

const issuer = 'restaurant-api';

export function issueToken(userId, secret) {
  return jwt.sign({}, secret, {
    algorithm: 'HS256',
    issuer,
    subject: String(userId),
    expiresIn: '1h',
  });
}

export function loadUser(database, secret, required = true) {
  return async (req, res, next) => {
    const authorization = req.get('Authorization');
    if (authorization === undefined && !required) {
      return next();
    }

    const match = /^Bearer ([^\s]+)$/i.exec(authorization ?? '');
    if (!match) {
      throw new ApiError(401, 'AUTH_REQUIRED', 'Укажи JWT в заголовке Authorization.');
    }

    let subject;
    try {
      const claims = jwt.verify(match[1], secret, { algorithms: ['HS256'], issuer });
      subject = claims.sub;
      if (typeof subject !== 'string' || !/^[1-9]\d{0,9}$/.test(subject) || Number(subject) > 2_147_483_647) {
        throw new Error('Invalid subject');
      }
    } catch {
      throw new ApiError(401, 'INVALID_TOKEN', 'JWT недействителен или просрочен.');
    }

    const user = await database.user.findUnique({
      where: { id: Number(subject) },
      select: { id: true, role: true },
    });
    if (!user) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Учётная запись недоступна.');
    }

    req.user = user;
    next();
  };
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      throw new ApiError(403, 'FORBIDDEN', 'Недостаточно прав для этой операции.');
    }
    next();
  };
}
