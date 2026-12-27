import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';
import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import type { MockInstance } from 'vitest';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { ProposalKeyFile } from './ProposalKeyFile';

/** Finds no file the first time it looks, and another process has made one by the time it writes. */
class RacedKeyFile extends ProposalKeyFile {
  private looked = false;

  constructor(
    folder: OfficeDataFolder,
    private readonly theirs: string,
  ) {
    super(folder);
  }

  protected override read(): string | undefined {
    if (this.looked) return super.read();
    this.looked = true;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, this.theirs);
    return undefined;
  }
}

/** A file system whose hard links fail with the code given, noting what stood at both ends when one was asked for. */
class LinklessKeyFile extends ProposalKeyFile {
  readonly seen: { from: string; to: boolean }[] = [];

  constructor(
    folder: OfficeDataFolder,
    private readonly code: string,
  ) {
    super(folder);
  }

  protected override link(from: string, to: string): void {
    this.seen.push({ from: readFileSync(from, 'utf8'), to: existsSync(to) });
    throw Object.assign(new Error(this.code), { code: this.code });
  }
}

describe('ProposalKeyFile', () => {
  let folder: string;

  const folderIn = (...root: string[]) =>
    mock<OfficeDataFolder>({
      globalPath: (...segments: string[]) => join(...root, 'global', ...segments),
    });

  const keyFileIn = (...root: string[]) => new ProposalKeyFile(folderIn(...root));

  const stored = () => readFile(join(folder, 'global', 'proposal-key'), 'utf8');

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-proposal-key-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('makes a random key the first time and keeps it for its owner only', async () => {
    // Arrange
    const file = keyFileIn(folder, 'nested');

    // Act
    const [key] = file.key();

    // Assert
    const path = join(folder, 'nested', 'global', 'proposal-key');
    expect({
      shape: /^[A-Za-z0-9_-]{43}$/.test(key ?? ''),
      stored: await readFile(path, 'utf8'),
      mode: ((await stat(path)).mode & 0o077) === 0 || process.platform === 'win32',
    }).toEqual({ shape: true, stored: key, mode: true });
  });

  it('keeps the stored key across restarts', () => {
    // Arrange
    const [first] = keyFileIn(folder).key();

    // Act
    const [second] = keyFileIn(folder).key();

    // Assert
    expect(second).toBe(first);
  });

  it('reads the file once', async () => {
    // Arrange
    const file = keyFileIn(folder);
    const [first] = file.key();
    await writeFile(join(folder, 'global', 'proposal-key'), 'x'.repeat(50));

    // Act
    const [second] = file.key();

    // Assert
    expect(second).toBe(first);
  });

  it('takes the key another process stored while this one was making its own', () => {
    // Arrange
    const theirs = 'k'.repeat(43);
    const file = new RacedKeyFile(folderIn(folder), theirs);

    // Act
    const [key] = file.key();

    // Assert
    expect(key).toBe(theirs);
  });

  it('writes the whole key aside before the file appears, and leaves nothing aside', async () => {
    // Arrange
    const file = new LinklessKeyFile(folderIn(folder), 'ENOTSUP');

    // Act
    const [key] = file.key();

    // Assert
    expect(file.seen).toEqual([{ from: key, to: false }]);
    expect(await readdir(join(folder, 'global'))).toEqual(['proposal-key']);
  });

  it('leaves only the key where links work', async () => {
    // Act
    keyFileIn(folder).key();

    // Assert
    expect(await readdir(join(folder, 'global'))).toEqual(['proposal-key']);
  });

  it.each(['ENOTSUP', 'EPERM', 'EXDEV'])(
    'creates the file in place where linking fails with %s',
    async (code) => {
      // Arrange
      const file = new LinklessKeyFile(folderIn(folder), code);

      // Act
      const [key] = file.key();

      // Assert
      expect(await stored()).toBe(key);
    },
  );

  describe('a file that holds no key', () => {
    let warn: MockInstance<CustomLogger['warn']>;

    beforeEach(async () => {
      warn = vi.spyOn(CustomLogger.prototype, 'warn').mockImplementation(() => undefined);
      await mkdir(join(folder, 'global'));
    });

    afterEach(() => warn.mockRestore());

    it.each([
      ['too weak', 'abc'],
      ['empty', ''],
    ])('fails and leaves a file that is %s as it is', async (_name, content) => {
      // Arrange
      await writeFile(join(folder, 'global', 'proposal-key'), content);

      // Act
      const [key, failure] = keyFileIn(folder).key();

      // Assert
      expect({ key, failed: failure?.name, stored: await stored() }).toEqual({
        key: undefined,
        failed: 'StorageFailure',
        stored: content,
      });
    });

    it('says so once, naming the file and nothing of what it holds', async () => {
      // Arrange
      await writeFile(join(folder, 'global', 'proposal-key'), 'not-the-key');
      const file = keyFileIn(folder);

      // Act
      file.key();
      file.key();

      // Assert
      expect(warn.mock.calls).toEqual([
        [
          `The key of the tool proposals cannot be read or made: check ${join(folder, 'global', 'proposal-key')}.`,
        ],
      ]);
    });

    it('gives the key once the file is deleted, with no restart', async () => {
      // Arrange
      await writeFile(join(folder, 'global', 'proposal-key'), 'abc');
      const file = keyFileIn(folder);
      file.key();
      await rm(join(folder, 'global', 'proposal-key'));

      // Act
      const [key] = file.key();

      // Assert
      expect(key).toBe(await stored());
    });

    it('fails when something that cannot be read is in the file’s place', async () => {
      // Arrange
      await mkdir(join(folder, 'global', 'proposal-key'));

      // Act
      const [key, failure] = keyFileIn(folder).key();

      // Assert
      expect({ key, failed: failure?.name }).toEqual({ key: undefined, failed: 'StorageFailure' });
    });

    it('fails when another process made a file that holds no key', () => {
      // Arrange
      const file = new RacedKeyFile(folderIn(folder), 'abc');

      // Act
      const [key, failure] = file.key();

      // Assert
      expect({ key, failed: failure?.name }).toEqual({ key: undefined, failed: 'StorageFailure' });
    });
  });
});
