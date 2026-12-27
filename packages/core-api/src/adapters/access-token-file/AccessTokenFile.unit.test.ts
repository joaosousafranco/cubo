import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { AccessTokenFile } from './AccessTokenFile';

/** Finds no file the first time it looks, and another process has made one by the time it writes. */
class RacedTokenFile extends AccessTokenFile {
  private looked = false;

  constructor(
    folder: OfficeDataFolder,
    private readonly theirs: string,
  ) {
    super(folder);
  }

  protected override async read(): Promise<string | undefined> {
    if (this.looked) return super.read();
    this.looked = true;
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, this.theirs);
    return undefined;
  }
}

/** A file system whose hard links fail with the code given, noting what stood at both ends when one was asked for. */
class LinklessTokenFile extends AccessTokenFile {
  readonly seen: { from: string; to: boolean }[] = [];

  constructor(
    folder: OfficeDataFolder,
    private readonly code: string,
  ) {
    super(folder);
  }

  protected override async link(from: string, to: string): Promise<void> {
    this.seen.push({
      from: await readFile(from, 'utf8'),
      to: await stat(to).then(
        () => true,
        () => false,
      ),
    });
    throw Object.assign(new Error(this.code), { code: this.code });
  }
}

describe('AccessTokenFile', () => {
  let folder: string;

  const folderIn = (...root: string[]) =>
    mock<OfficeDataFolder>({
      globalPath: (...segments: string[]) => join(...root, 'global', ...segments),
    });

  const tokenFileIn = (...root: string[]) => new AccessTokenFile(folderIn(...root));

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

    it('takes the token another process stored while this one was making its own', async () => {
      // Arrange
      const theirs = 't'.repeat(32);
      const file = new RacedTokenFile(folderIn(folder), theirs);

      // Act
      const token = await file.token();

      // Assert
      expect({ token, stored: await readFile(join(folder, 'global', 'token'), 'utf8') }).toEqual({
        token: theirs,
        stored: theirs,
      });
    });

    it('replaces a weak token another process left while this one was making its own', async () => {
      // Arrange
      const file = new RacedTokenFile(folderIn(folder), 'abc');

      // Act
      const token = await file.token();

      // Assert
      expect({
        strong: /^[A-Za-z0-9_-]{32}$/.test(token),
        stored: await readFile(join(folder, 'global', 'token'), 'utf8'),
      }).toEqual({ strong: true, stored: token });
    });
  });

  describe('creating the file', () => {
    it('writes the whole token aside before the file appears, and leaves nothing aside', async () => {
      // Arrange
      const file = new LinklessTokenFile(folderIn(folder), 'ENOTSUP');

      // Act
      const token = await file.token();

      // Assert
      expect(file.seen).toEqual([{ from: token, to: false }]);
      expect(await readdir(join(folder, 'global'))).toEqual(['token']);
    });

    it('leaves only the token where links work', async () => {
      // Act
      await tokenFileIn(folder).token();

      // Assert
      expect(await readdir(join(folder, 'global'))).toEqual(['token']);
    });

    it.each(['ENOTSUP', 'EPERM', 'EXDEV'])(
      'creates the file in place where linking fails with %s',
      async (code) => {
        // Arrange
        const file = new LinklessTokenFile(folderIn(folder), code);

        // Act
        const token = await file.token();

        // Assert
        const path = join(folder, 'global', 'token');
        expect({
          stored: await readFile(path, 'utf8'),
          mode: ((await stat(path)).mode & 0o077) === 0 || process.platform === 'win32',
        }).toEqual({ stored: token, mode: true });
      },
    );
  });

  describe('unhappy path', () => {
    it('rejects when the token cannot be stored', async () => {
      // Arrange
      await mkdir(join(folder, 'global', 'token'), { recursive: true });

      // Act
      const token = tokenFileIn(folder).token();

      // Assert
      await expect(token).rejects.toMatchObject({ code: expect.stringMatching(/^E/) });
    });
  });
});
