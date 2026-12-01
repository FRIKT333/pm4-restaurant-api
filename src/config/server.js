export function readServerConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  const jwtSecret = env.JWT_SECRET ?? '';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535.');
  }
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET должен содержать не менее 32 байт.');
  }

  return { port, jwtSecret };
}
