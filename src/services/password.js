import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const keyLength = 64;
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, keyLength, options);
  return [salt.toString('hex'), key.toString('hex')].join(':');
}

export async function verifyPassword(password, storedHash) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(storedHash)) {
    return false;
  }

  const [saltHex, keyHex] = storedHash.split(':');
  const expected = Buffer.from(keyHex, 'hex');
  const candidate = await deriveKey(password, Buffer.from(saltHex, 'hex'), keyLength, options);
  return timingSafeEqual(candidate, expected);
}
