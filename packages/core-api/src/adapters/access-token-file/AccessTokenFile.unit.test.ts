import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { AccessTokenFile } from './AccessTokenFile';

describe('AccessTokenFile', () => {
  let folder: string;

  const tokenFileIn = (...root: string[]) =>
    new AccessTokenFile(
      mock<OfficeDataFolder>({
        globalPath: (...segments: string[]) => join(...root, 'global', ...segments),
      }),
    );

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-token-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  describe('happy path', () => {
    it('creates and stores a random token the first time', async () => {
      // Arrange
      const file = tokenFileIn(folder, 'nested');

      // Act
      const token = await file.token();

      // Assert
      expect({
        token: /^[A-Za-z0-9_-]{32}$/.test(token),
        stored: await readFile(join(folder, 'nested', 'global', 'token'), 'utf8'),
      }).toEqual({
        token: true,
        stored: token,
      });
    });

    it('keeps the stored token so bookmarks keep working', async () => {
      // Arrange
      const first = await tokenFileIn(folder).token();

      // Act
      const second = await tokenFileIn(folder).token();

      // Assert
      expect(second).toBe(first);
    });

    it('reads the file once and gives the same token after', async () => {
      // Arrange
      const file = tokenFileIn(folder);
      const first = await file.token();
      await writeFile(join(folder, 'global', 'token'), 'x'.repeat(40));

      // Act
      const second = await file.token();

      // Assert
      expect(second).toBe(first);
    });

    it('replaces a stored token that is too weak', async () => {
      // Arrange
      await mkdir(join(folder, 'global'));
      await writeFile(join(folder, 'global', 'token'), 'abc');

      // Act
      const token = await tokenFileIn(folder).token();

      // Assert
      expect(token).not.toBe('abc');
    });
  });
});
