import { chmod, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Ok } from '@jsfsi-core/ts-crossplatform';

import { CopyTooLargeFailure } from '../../domain/models/workspace/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import {
  attempt,
  ContentStore,
  codeOf,
  hashesOf,
  messageOf,
  scanFolder,
  stampFolder,
  walkFolder,
} from './FolderSnapshot';

const asRoot = process.getuid?.() === 0;

describe('FolderSnapshot', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'xp-snapshot-'));
    await mkdir(join(root, 'src', 'empty'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'left-pad'), { recursive: true });
    await mkdir(join(root, 'packages', 'web', 'dist'), { recursive: true });
    await mkdir(join(root, '.git'));
    await writeFile(join(root, 'README.md'), '# Orders\n');
    await writeFile(join(root, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(root, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1;\n');
    await writeFile(join(root, '.git', 'HEAD'), 'ref\n');
    await symlink('README.md', join(root, 'src', 'readme-link'));
  });

  afterEach(async () => {
    await chmod(join(root, 'src'), 0o755).catch(() => undefined);
    await chmod(join(root, 'packages'), 0o755).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  });

  describe('walkFolder', () => {
    it('finds files, links and folders, links the folders tools make and leaves git out', async () => {
      // Act
      const scan = await walkFolder(root);

      // Assert
      expect(scan.files.map((file) => [file.path, file.link])).toEqual(
        expect.arrayContaining([
          ['README.md', undefined],
          ['src/app.ts', undefined],
          ['src/readme-link', 'README.md'],
        ]),
      );
      expect(scan.files).toHaveLength(3);
      expect(scan.folders).toEqual(['packages', 'packages/web', 'src', 'src/empty']);
      expect(scan.linked).toEqual(['node_modules', 'packages/web/dist']);
      expect(scan.bytes).toBe(20);
    });

    it('counts a link named like a linked folder as linked', async () => {
      // Arrange
      await symlink(join(root, 'src'), join(root, 'src', 'build'));

      // Act
      const scan = await walkFolder(root);

      // Assert
      expect(scan.linked).toContain('src/build');
    });

    it.skipIf(process.platform === 'win32')('leaves out what is neither a file, a link nor a folder', async () => {
      // Arrange
      const server = createServer();
      await new Promise<void>((done) => server.listen(join(root, 'src', 'office.sock'), done));

      // Act
      const scan = await walkFolder(root);
      server.close();

      // Assert
      expect(scan.files.map((file) => file.path)).not.toContain('src/office.sock');
    });
  });

  describe('scanFolder', () => {
    it('walks a folder within the limits', async () => {
      // Act
      const [scan] = await scanFolder(root, { files: 10, bytes: 1000 });

      // Assert
      expect(scan?.files).toHaveLength(3);
    });

    it.each([
      ['files', { files: 1, bytes: 1000 }],
      ['bytes', { files: 10, bytes: 5 }],
    ])('stops once the folder holds more %s than the limits allow', async (_, limits) => {
      // Act
      const [, failure] = await scanFolder(root, limits);

      // Assert
      expect(failure).toBeInstanceOf(CopyTooLargeFailure);
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'sets aside a folder it may not list once, and the files of one it may list but not enter, and goes on',
      async () => {
        // Arrange
        await chmod(join(root, 'packages'), 0o000);
        await chmod(join(root, 'src'), 0o444);

        // Act
        const [scan] = await scanFolder(root, { files: 10, bytes: 1000 });

        // Assert
        expect({ files: scan?.files.map((file) => file.path), refused: scan?.refused }).toEqual({
          files: ['README.md'],
          refused: expect.arrayContaining([
            { path: 'packages', at: join(root, 'packages'), operation: 'list', code: 'EACCES' },
            { path: 'src/app.ts', at: join(root, 'src', 'app.ts'), operation: 'read', code: 'EACCES' },
            { path: 'src/empty', at: join(root, 'src', 'empty'), operation: 'list', code: 'EACCES' },
          ]),
        });
        expect(scan?.refused).toHaveLength(4);
      },
    );

    it.skipIf(asRoot || process.platform === 'win32')('fails a whole walk on a folder it may not list', async () => {
      // Arrange
      await chmod(join(root, 'packages'), 0o000);

      // Act
      const walking = walkFolder(root);

      // Assert
      await expect(walking).rejects.toMatchObject({ code: 'EACCES' });
    });
  });

  describe('stampFolder', () => {
    it('hashes each file, a link by where it leads, and reads again only files whose size or time changed', async () => {
      // Arrange
      const first = await stampFolder(root, await walkFolder(root));
      await writeFile(join(root, 'src', 'app.ts'), 'export {}!\n');
      const stamp = first['src/app.ts'];
      await utimes(join(root, 'src', 'app.ts'), new Date(), new Date((stamp?.mtimeMs ?? 0) + 0));
      const forged = {
        ...first,
        'README.md': { hash: 'remembered', size: 9, mtimeMs: first['README.md']?.mtimeMs ?? 0 },
      };

      // Act
      const second = await stampFolder(root, await walkFolder(root), forged);

      // Assert
      expect(first['src/readme-link']?.hash).toBe('link:README.md');
      expect(first['README.md']?.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(second['README.md']?.hash).toBe('remembered');
      expect(second['src/app.ts']?.hash).not.toBe(first['src/app.ts']?.hash);
      expect(hashesOf(second)).toEqual({
        'README.md': 'remembered',
        'src/app.ts': second['src/app.ts']?.hash,
        'src/readme-link': 'link:README.md',
      });
    });
  });

  describe('ContentStore', () => {
    it('keeps a file once by its hash and writes it back elsewhere', async () => {
      // Arrange
      const store = new ContentStore(join(root, 'store'));

      // Act
      await store.put(join(root, 'README.md'), 'abcdef');
      await store.put(join(root, 'src', 'app.ts'), 'abcdef');
      await store.copyTo('abcdef', join(root, 'out', 'again.md'));

      // Assert
      expect(store.has('abcdef')).toBe(true);
      expect(store.has('fedcba')).toBe(false);
      expect((await store.read('abcdef')).toString()).toBe('# Orders\n');
      expect(await readFile(join(root, 'out', 'again.md'), 'utf8')).toBe('# Orders\n');
    });
  });

  describe('errors', () => {
    it.each([
      [Object.assign(new Error('busy'), { code: 'EBUSY' }), 'EBUSY'],
      [Object.assign(new Error('odd'), { code: 5 }), ''],
      [new Error('plain'), ''],
      ['text', ''],
    ])('reads the code of %j', (error, expected) => {
      // Act
      const code = codeOf(error);

      // Assert
      expect(code).toBe(expected);
    });

    it.each([
      [new Error('broke'), 'broke'],
      ['text', 'text'],
    ])('reads what %j says', (error, expected) => {
      // Act
      const message = messageOf(error);

      // Assert
      expect(message).toBe(expected);
    });

    it('gives work’s result back, or its error as a workspace failure', async () => {
      // Act
      const [value] = await attempt('Counting', async () => Ok(3));
      const [, failure] = await attempt('Counting', async () => {
        throw new Error('no disk');
      });

      // Assert
      expect(value).toBe(3);
      expect(failure).toEqual(new WorkspaceFailure('Counting: no disk'));
    });
  });
});
