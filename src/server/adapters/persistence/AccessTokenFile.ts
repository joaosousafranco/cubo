import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const TOKEN = /^[A-Za-z0-9_-]{32,}$/;

export async function loadOrCreateAccessToken(path: string): Promise<string> {
  const stored = (await readFile(path, 'utf8').catch(() => '')).trim();
  if (TOKEN.test(stored)) return stored;
  const token = randomBytes(24).toString('base64url');
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, token, { mode: 0o600 });
  return token;
}
