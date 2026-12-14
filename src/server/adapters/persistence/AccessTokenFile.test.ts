import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadOrCreateAccessToken } from './AccessTokenFile';

describe('loadOrCreateAccessToken', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-token-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('creates and stores a random token the first time', async () => {
    // Arrange
    const path = join(folder, 'nested', 'token');

    // Act
    const token = await loadOrCreateAccessToken(path);

    // Assert
    expect({ token: /^[A-Za-z0-9_-]{32}$/.test(token), stored: await readFile(path, 'utf8') }).toEqual({
      token: true,
      stored: token,
    });
  });

  it('keeps the stored token so bookmarks keep working', async () => {
    // Arrange
    const path = join(folder, 'token');
    const first = await loadOrCreateAccessToken(path);

    // Act
    const second = await loadOrCreateAccessToken(path);

    // Assert
    expect(second).toBe(first);
  });

  it('replaces a stored token that is too weak', async () => {
    // Arrange
    const path = join(folder, 'token');
    await writeFile(path, 'abc');

    // Act
    const token = await loadOrCreateAccessToken(path);

    // Assert
    expect(token).not.toBe('abc');
  });
});
