import { ApiError } from '../http/api-error.js';

export function validate(schema, source = 'body') {
  return (req, res, next) => {
    if (source === 'body' && req.is('application/json') === false) {
      throw new ApiError(415, 'JSON_REQUIRED', 'Передай тело запроса в формате JSON.');
    }

    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      throw new ApiError(400, 'VALIDATION_ERROR', 'Проверь поля запроса.', details);
    }

    req.validated ??= {};
    req.validated[source] = result.data;
    next();
  };
}
