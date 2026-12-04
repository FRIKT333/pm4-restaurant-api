import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { openLocalPostgres } from './local-postgres.js';

const verify = process.argv.includes('--verify');
const projectId = createHash('sha256').update(process.cwd().toLowerCase()).digest('hex').slice(0, 12);
const localDirectory = resolve(process.env.LOCALAPPDATA, 'RestaurantApi', projectId);
const credentialsPath = resolve(localDirectory, '.env');
const prismaCli = resolve('node_modules', 'prisma', 'build', 'index.js');
const appName = 'restaurant_api';
const testName = 'restaurant_api_test';
const postgresPort = 54328;
const apiPort = 3000;
const menuUrl = `http://127.0.0.1:${apiPort}/`;
const categoryUrl = new URL('api/categories', menuUrl).href;

async function getCredentials() {
  await mkdir(localDirectory, { recursive: true });
  const env = {
    DATABASE_PASSWORD: randomBytes(24).toString('hex'),
    JWT_SECRET: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: 'admin@example.test',
    ADMIN_PASSWORD: randomBytes(18).toString('base64url'),
  };

  try {
    const contents = Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n');
    await writeFile(credentialsPath, contents + '\n', { flag: 'wx' });
    return env;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const saved = parseEnv(await readFile(credentialsPath, 'utf8'));
    if (!saved.DATABASE_PASSWORD || !saved.JWT_SECRET || !saved.ADMIN_EMAIL || !saved.ADMIN_PASSWORD) {
      throw new Error(`Проверь параметры в ${credentialsPath}`);
    }
    return saved;
  }
}

async function runNode(env, args) {
  const child = spawn(process.execPath, args, { env, stdio: 'inherit', windowsHide: true });
  const [code, signal] = await once(child, 'exit');
  if (code !== 0) throw new Error(`${args.join(' ')} завершился с кодом ${code ?? signal}`);
}

async function main() {
  const { DATABASE_PASSWORD, ...credentials } = await getCredentials();
  const postgres = await openLocalPostgres(localDirectory, postgresPort, DATABASE_PASSWORD);

  try {
    const env = { ...process.env, ...credentials, PORT: String(apiPort), DATABASE_URL: await postgres.ensureDatabase(appName) };
    await runNode(env, [prismaCli, 'generate']);
    await runNode(env, [prismaCli, 'migrate', 'deploy']);
    await runNode({ ...env, RESTAURANT_DEMO_MENU: verify ? '0' : '1' }, ['prisma/seed.js']);

    if (verify) {
      const testUrl = await postgres.ensureDatabase(testName);
      await runNode({ ...env, DATABASE_URL: testUrl }, [prismaCli, 'migrate', 'deploy']);
      await runNode(env, ['--test', 'test/*.test.js']);
      await runNode({ ...env, TEST_DATABASE_URL: testUrl }, ['--test', 'test/api.integration.js']);
    }

    const { listenApi } = await import('../src/server.js');
    const { server, stop } = await listenApi(env);
    try {
      const response = await fetch(categoryUrl, { signal: AbortSignal.timeout(5000) });
      if (!response.ok || !Array.isArray(await response.json())) {
        throw new Error(`Проверка ${categoryUrl} завершилась ошибкой HTTP ${response.status}`);
      }
      console.log(`HTTP ${response.status} ${categoryUrl}`);
      console.log(`Данные для входа администратора: ${credentialsPath}`);
      if (!verify) {
        console.log(`Меню ресторана: ${menuUrl}`);
        const browser = spawn('explorer.exe', [menuUrl], { detached: true, stdio: 'ignore', windowsHide: true });
        browser.on('error', () => console.log(`Открой вручную ${menuUrl}`));
        browser.unref();
        console.log('Нажми Ctrl+C, чтобы остановить сервер.');
        await new Promise((done) => {
          const onSignal = () => {
            process.off('SIGINT', onSignal);
            process.off('SIGTERM', onSignal);
            done();
          };
          process.on('SIGINT', onSignal);
          process.on('SIGTERM', onSignal);
          server.once('close', done);
        });
      }
    } finally {
      await stop();
    }
  } finally {
    await postgres.stop();
  }
}

main().catch((error) => {
  console.error('Запуск API не удался:', error.message, error.cause?.message ?? '');
  process.exitCode = 1;
});
