import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { ProposalKeyFile } from './ProposalKeyFile';

describe('ProposalKeyFile', () => {
  let folder: string;

  const keyFileIn = (...root: string[]) =>
    new ProposalKeyFile(
      mock<OfficeDataFolder>({
        globalPath: (...segments: string[]) => join(...root, 'global', ...segments),
      }),
    );

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-proposal-key-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('makes a random key the first time and keeps it for its owner only', async () => {
    // Arrange
    const file = keyFileIn(folder, 'nested');

    // Act
    const key = file.key();

    // Assert
    const path = join(folder, 'nested', 'global', 'proposal-key');
    expect({
      shape: /^[A-Za-z0-9_-]{43}$/.test(key),
      stored: await readFile(path, 'utf8'),
      mode: ((await stat(path)).mode & 0o077) === 0 || process.platform === 'win32',
    }).toEqual({ shape: true, stored: key, mode: true });
  });

  it('keeps the stored key across restarts', () => {
    // Arrange
    const first = keyFileIn(folder).key();

    // Act
    const second = keyFileIn(folder).key();

    // Assert
    expect(second).toBe(first);
  });

  it('reads the file once', async () => {
    // Arrange
    const file = keyFileIn(folder);
    const first = file.key();
    await writeFile(join(folder, 'global', 'proposal-key'), 'x'.repeat(50));

    // Act
    const second = file.key();

    // Assert
    expect(second).toBe(first);
  });

  it('replaces a stored key that is too weak', async () => {
    // Arrange
    await mkdir(join(folder, 'global'));
    await writeFile(join(folder, 'global', 'proposal-key'), 'abc');

    // Act
    const key = keyFileIn(folder).key();

    // Assert
    expect(key).not.toBe('abc');
  });
});
