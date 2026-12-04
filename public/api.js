export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `Сервер вернул HTTP ${status}.`);
    this.status = status;
    this.code = body?.code;
  }
}

export async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('API не отвечает. Проверьте, запущен ли сервер, и попробуйте снова.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error);
  if (data === null) throw new Error('Сервер прислал ответ в неизвестном формате.');
  return data;
}
