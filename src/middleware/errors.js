import { ApiError } from '../http/api-error.js';

const databaseErrors = {
  P2002: [409, 'ALREADY_EXISTS', 'Запись с такими данными уже существует.'],
  P2003: [409, 'RELATED_RECORDS', 'Операция конфликтует со связанными данными.'],
  P2025: [404, 'NOT_FOUND', 'Запись не найдена.'],
  P2034: [409, 'CONCURRENT_UPDATE', 'Данные изменились одновременно. Повтори запрос.'],
};

const adapterErrorCodes = {
  UniqueConstraintViolation: 'P2002',
  ForeignKeyConstraintViolation: 'P2003',
  TransactionWriteConflict: 'P2034',
};

// PostgreSQL 18 reports ON DELETE RESTRICT as SQLSTATE 23001.
// Prisma's adapter can pass that code through as a raw PostgreSQL error.
const postgresErrorCodes = { '23001': 'P2003' };

export function missingRoute() {
  throw new ApiError(404, 'NOT_FOUND', 'Маршрут не найден.');
}

export function handleError(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let response = error;
  if (!(error instanceof ApiError)) {
    const adapterError = error.name === 'DriverAdapterError' ? error.cause : undefined;
    const databaseCode = error.code ?? adapterErrorCodes[adapterError?.kind] ?? postgresErrorCodes[adapterError?.code];
    if (error.type === 'entity.parse.failed') {
      response = new ApiError(400, 'INVALID_JSON', 'Некорректный JSON.');
    } else if (error.type === 'entity.too.large') {
      response = new ApiError(413, 'BODY_TOO_LARGE', 'Тело запроса превышает 100 КБ.');
    } else if (error.status === 415) {
      response = new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Формат запроса не поддерживается.');
    } else if (error.status === 400) {
      response = new ApiError(400, 'INVALID_REQUEST', 'Некорректный запрос.');
    } else if (Object.hasOwn(databaseErrors, databaseCode)) {
      response = new ApiError(...databaseErrors[databaseCode]);
    } else {
      console.error('Ошибка обработки запроса', { type: error.name, code: error.code });
      response = new ApiError(500, 'INTERNAL_ERROR', 'Внутренняя ошибка сервера.');
    }
  }

  if (response.status === 401) {
    res.set('WWW-Authenticate', 'Bearer');
  }

  const body = { code: response.code, message: response.message };
  if (response.details) {
    body.details = response.details;
  }
  return res.status(response.status).json({ error: body });
}
