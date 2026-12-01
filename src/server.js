import { once } from 'node:events';
import { createApp } from './app.js';
import { createDatabase } from './config/database.js';
import { readServerConfig } from './config/server.js';

export async function listenApi(env = process.env) {
  const { port, jwtSecret } = readServerConfig(env);
  const database = createDatabase(env.DATABASE_URL);

  try {
    await database.$connect();
    const server = createApp(database, jwtSecret).listen(port, '127.0.0.1');
    await once(server, 'listening');
    console.log('REST API доступен по адресу http://127.0.0.1:' + port + '/api');

    async function stop() {
      try {
        if (server.listening) {
          await new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
          });
        }
      } finally {
        await database.$disconnect();
      }
    }

    return { server, stop };
  } catch (error) {
    await database.$disconnect();
    throw error;
  }
}

if (import.meta.main) {
  try {
    const { stop } = await listenApi();
    let stopping = false;

    async function shutdown() {
      if (stopping) return;
      stopping = true;
      try {
        await stop();
      } catch (error) {
        console.error('Ошибка закрытия соединения:', error.name);
        process.exitCode = 1;
      }
    }

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error('Запуск API не удался:', error.code ?? error.message);
    process.exitCode = 1;
  }
}
