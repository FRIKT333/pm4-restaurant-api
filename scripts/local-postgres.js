import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { initdb } from '@embedded-postgres/windows-x64';
import pg from 'pg';

const run = promisify(execFile);
const host = '127.0.0.1';
const user = 'restaurant';
const asciiPath = /^[\x20-\x7e]+$/;

async function getPostgresBin(localDirectory) {
  // On Windows, initdb uses the executable path while building a UTF-8 catalog.
  // An ANSI-encoded path inherited from node_modules can break that step.
  if (asciiPath.test(initdb)) return dirname(initdb);

  const installed = dirname(dirname(initdb));
  const { version } = JSON.parse(await readFile(resolve(installed, '..', 'package.json'), 'utf8'));
  const prefix = `postgres-${version}-`;
  const entries = await readdir(localDirectory, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const directory = resolve(localDirectory, entry.name);
    if (existsSync(resolve(directory, '.ready'))) return resolve(directory, 'bin');
  }

  const native = await mkdtemp(resolve(localDirectory, prefix));
  try {
    await cp(installed, native, { recursive: true });
    await writeFile(resolve(native, '.ready'), '');
  } catch (error) {
    if (dirname(await realpath(native)) === localDirectory) await rm(native, { recursive: true, force: true });
    throw error;
  }
  return resolve(native, 'bin');
}

export async function openLocalPostgres(projectDataDirectory, port, password) {
  const localDirectory = await realpath(projectDataDirectory);
  if (!asciiPath.test(localDirectory)) {
    throw new Error(`Для локального PostgreSQL нужен путь без кириллицы и других символов вне ASCII. Текущий путь: ${localDirectory}`);
  }

  const data = resolve(localDirectory, 'data');
  const log = resolve(localDirectory, 'postgres.log');
  const bin = await getPostgresBin(localDirectory);
  const pgCtl = resolve(bin, 'pg_ctl.exe');
  const runPostgres = (command, args) => run(resolve(bin, `${command}.exe`), args, { cwd: localDirectory, windowsHide: true });
  const control = (command, ...args) => runPostgres('pg_ctl', [command, '-D', data, ...args]);

  if (!existsSync(resolve(data, 'PG_VERSION'))) {
    const passwordFile = resolve(localDirectory, `initdb-${randomUUID()}.pw`);
    await writeFile(passwordFile, `${password}\n`, { flag: 'wx' });
    try {
      await runPostgres('initdb', ['-D', data, '-U', user, '-A', 'scram-sha-256', '--pwfile', passwordFile,
        '--encoding=UTF8', '--locale=C']);
    } finally {
      await rm(passwordFile, { force: true });
    }
  }

  let startedHere = false;
  try {
    await control('status');
  } catch (error) {
    if (error.code !== 3) throw error;
    try {
      const args = ['start', '-D', data, '-w', '-t', '30', '-l', log, '-o', `-h ${host} -p ${port}`];
      // PostgreSQL can retain handles inherited from pg_ctl on Windows.
      // Wait for pg_ctl itself to exit, without waiting for its streams to close.
      const child = spawn(pgCtl, args, { cwd: localDirectory, stdio: 'ignore', windowsHide: true });
      const [code, signal] = await once(child, 'exit');
      if (code !== 0) throw new Error(`pg_ctl завершился с кодом ${code ?? signal}`);
      startedHere = true;
    } catch (startError) {
      throw new Error(`PostgreSQL не запустился. Журнал: ${log}`, { cause: startError });
    }
  }

  async function ensureDatabase(name) {
    const client = new pg.Client({ host, port, user, password, database: 'postgres', connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
      if (rowCount === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
    } finally {
      await client.end();
    }

    return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${name}?schema=public`;
  }

  async function stop() {
    if (startedHere) await control('stop', '-w', '-m', 'fast');
  }

  return { ensureDatabase, stop };
}
