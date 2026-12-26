import { execFile } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TestModels } from '../../../test/TestModels';
import { FileExistsFailure } from '../../domain/models/FileExistsFailure';
import { FileNotFoundFailure } from '../../domain/models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../domain/models/FileNotReadableFailure';
import { MAX_ENTRIES, MAX_READ_BYTES } from '../../domain/models/Files';
import { InvalidPathFailure } from '../../domain/models/InvalidPathFailure';
import { NodeWorkspaceFiles } from './NodeWorkspaceFiles';

const models = new TestModels();

/** Files whose folder changes between the first look at a path and the check after the file is opened. */
class SwappedFiles extends NodeWorkspaceFiles {
  private looks = 0;

  constructor(private readonly then: string) {
    super(models.files);
  }

  protected override locate(
    ...[root, path, kind]: Parameters<NodeWorkspaceFiles['locate']>
  ): ReturnType<NodeWorkspaceFiles['locate']> {
    this.looks += 1;
    return super.locate(root, this.looks === 1 ? path : this.then, kind);
  }
}

/** Files that see what a test says at the moment a file is opened or looked at. */
class WatchedFiles extends NodeWorkspaceFiles {
  closed = 0;
  looks = 0;
  onSecondLook: () => Promise<void> = async () => undefined;
  refuseStat = false;

  constructor() {
    super(models.files);
  }

  protected override async locate(
    ...[root, path, kind]: Parameters<NodeWorkspaceFiles['locate']>
  ): ReturnType<NodeWorkspaceFiles['locate']> {
    this.looks += 1;
    if (this.looks === 2) await this.onSecondLook();
    return super.locate(root, path, kind);
  }

  protected override async openFile(
    ...[absolute, flags]: Parameters<NodeWorkspaceFiles['openFile']>
  ): ReturnType<NodeWorkspaceFiles['openFile']> {
    const handle = await super.openFile(absolute, flags);
    const close = handle.close.bind(handle);
    handle.close = async () => {
      this.closed += 1;
      return close();
    };
    return handle;
  }

  protected override statOf(
    ...[absolute]: Parameters<NodeWorkspaceFiles['statOf']>
  ): ReturnType<NodeWorkspaceFiles['statOf']> {
    return this.refuseStat ? Promise.resolve(undefined) : super.statOf(absolute);
  }
}

async function bytesOf(chunks: AsyncIterable<Uint8Array>): Promise<string> {
  const read: Uint8Array[] = [];
  for await (const chunk of chunks) read.push(chunk);
  return Buffer.concat(read).toString();
}

describe('NodeWorkspaceFiles', () => {
  let parent: string;
  let root: string;
  const files = new NodeWorkspaceFiles(models.files);

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-files-'));
    root = join(parent, 'orders-api');
    await mkdir(join(root, 'src'), { recursive: true });
    await mkdir(join(root, '.git'));
    await writeFile(join(root, 'README.md'), '# Orders\n');
    await writeFile(join(root, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(parent, 'secret.txt'), 'secret');
  });

  afterEach(async () => {
    await chmod(join(root, 'locked'), 0o700).catch(() => undefined);
    await rm(parent, { recursive: true, force: true });
  });

  describe('list', () => {
    it('lists a folder, folders first, without .git', async () => {
      // Act
      const [listing] = await files.list(root, '');

      // Assert
      expect(listing).toEqual({
        entries: [
          { name: 'src', path: 'src', kind: 'folder' },
          { name: 'README.md', path: 'README.md', kind: 'file', size: 9 },
        ],
        truncated: false,
      });
    });

    it('lists a folder inside, and leaves out a link that leads nowhere', async () => {
      // Arrange
      await symlink(join(root, 'missing'), join(root, 'src', 'broken'));

      // Act
      const [listing] = await files.list(root, 'src');

      // Assert
      expect(listing?.entries).toEqual([
        { name: 'app.ts', path: 'src/app.ts', kind: 'file', size: 11 },
      ]);
    });

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'says it may not read a folder the account may not list, rather than failing the request',
      async () => {
        // Arrange
        await mkdir(join(root, 'locked'));
        await chmod(join(root, 'locked'), 0o000);

        // Act
        const [listing, failure] = await files.list(root, 'locked');

        // Assert
        expect({ listing, failure }).toEqual({
          listing: undefined,
          failure: new FileNotReadableFailure('locked'),
        });
      },
    );

    it(`shows at most ${MAX_ENTRIES} entries`, async () => {
      // Arrange
      const many = join(root, 'many');
      await mkdir(many);
      await Promise.all(
        Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => writeFile(join(many, `f${i}`), '')),
      );

      // Act
      const [listing] = await files.list(root, 'many');

      // Assert
      expect({ count: listing?.entries.length, truncated: listing?.truncated }).toEqual({
        count: MAX_ENTRIES,
        truncated: true,
      });
    });

    it.each([
      ['a file', 'README.md'],
      ['a folder that is not there', 'nope'],
    ])('finds no folder at %s', async (_, path) => {
      // Act
      const [, failure] = await files.list(root, path);

      // Assert
      expect(failure).toBeInstanceOf(FileNotFoundFailure);
    });

    it('finds nothing in a workspace that is gone', async () => {
      // Act
      const [, failure] = await files.list(join(parent, 'gone'), '');

      // Assert
      expect(failure).toEqual(new FileNotFoundFailure(''));
    });

    it('refuses a link that leads out of the workspace', async () => {
      // Arrange
      await symlink(parent, join(root, 'out'));

      // Act
      const [, failure] = await files.list(root, 'out');

      // Assert
      expect(failure).toBeInstanceOf(InvalidPathFailure);
    });
  });

  describe('read', () => {
    it('reads a text file', async () => {
      // Act
      const [content] = await files.read(root, 'src/app.ts');

      // Assert
      expect(content).toEqual({ kind: 'text', text: 'export {};\n', size: 11 });
    });

    it('knows a binary file and one too large to read', async () => {
      // Arrange
      await writeFile(join(root, 'logo.png'), new Uint8Array([137, 80, 0, 1]));
      await writeFile(join(root, 'big.log'), Buffer.alloc(MAX_READ_BYTES + 1, 65));

      // Act
      const [binary] = await files.read(root, 'logo.png');
      const [large] = await files.read(root, 'big.log');

      // Assert
      expect([binary, large]).toEqual([
        { kind: 'binary', size: 4 },
        { kind: 'tooLarge', size: MAX_READ_BYTES + 1 },
      ]);
    });

    it('refuses a link to a file outside the workspace, and finds no file at a folder', async () => {
      // Arrange
      await symlink(join(parent, 'secret.txt'), join(root, 'secret.txt'));

      // Act
      const [, outside] = await files.read(root, 'secret.txt');
      const [, folder] = await files.read(root, 'src');

      // Assert
      expect([outside, folder]).toEqual([
        new InvalidPathFailure('secret.txt'),
        new FileNotFoundFailure('src'),
      ]);
    });

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'says it may not read a file the account may not open, rather than failing the request',
      async () => {
        // Arrange
        await chmod(join(root, 'README.md'), 0o000);

        // Act
        const [, failure] = await files.read(root, 'README.md');

        // Assert
        await chmod(join(root, 'README.md'), 0o644);
        expect(failure).toEqual(new FileNotReadableFailure('README.md'));
      },
    );
  });

  describe('resolve', () => {
    it('gives a file’s real path in the workspace, links followed', async () => {
      // Arrange
      await symlink(join(root, 'src', 'app.ts'), join(root, 'main.ts'));

      // Act
      const [path] = await files.resolve(root, 'main.ts');

      // Assert
      expect(path).toBe('src/app.ts');
    });

    it('finds no file that is not there', async () => {
      // Act
      const [, failure] = await files.resolve(root, 'nope.ts');

      // Assert
      expect(failure).toBeInstanceOf(FileNotFoundFailure);
    });
  });

  describe('openRaw', () => {
    it('opens a file once, to read all of it or a part, and tells its size and when it changed', async () => {
      // Arrange
      await utimes(
        join(root, 'README.md'),
        new Date('2026-01-02T03:04:05Z'),
        new Date('2026-01-02T03:04:05Z'),
      );

      // Act
      const [file] = await files.openRaw(root, 'README.md');
      const whole = file ? await bytesOf(file.read(0, 8)) : undefined;
      const part = file ? await bytesOf(file.read(2, 7)) : undefined;
      await file?.close();

      // Assert
      expect({ path: file?.path, size: file?.size, at: file?.modifiedAt, whole, part }).toEqual({
        path: 'README.md',
        size: 9,
        at: new Date('2026-01-02T03:04:05Z'),
        whole: '# Orders\n',
        part: 'Orders',
      });
    });

    it('keeps reading what it opened when the path is given to another file afterwards', async () => {
      // Arrange
      const [file] = await files.openRaw(root, 'README.md');
      await rm(join(root, 'README.md'));
      await writeFile(join(root, 'README.md'), 'other');

      // Act
      const text = file ? await bytesOf(file.read(0, 8)) : undefined;
      await file?.close();

      // Assert
      expect(text).toBe('# Orders\n');
    });

    it('gives a file’s real path in the workspace, links followed', async () => {
      // Arrange
      await symlink(join(root, 'src', 'app.ts'), join(root, 'main.ts'));

      // Act
      const [file] = await files.openRaw(root, 'main.ts');
      await file?.close();

      // Assert
      expect(file?.path).toBe('src/app.ts');
    });

    it('opens no file that is not there, a folder, or one a link leads out of the workspace', async () => {
      // Arrange
      await symlink(join(parent, 'secret.txt'), join(root, 'leak.txt'));

      // Act
      const [, missing] = await files.openRaw(root, 'nope.ts');
      const [, folder] = await files.openRaw(root, 'src');
      const [, leak] = await files.openRaw(root, 'leak.txt');

      // Assert
      expect([missing, folder, leak]).toEqual([
        new FileNotFoundFailure('nope.ts'),
        new FileNotFoundFailure('src'),
        new InvalidPathFailure('leak.txt'),
      ]);
    });

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'says it may not read a file the account may not open',
      async () => {
        // Arrange
        await chmod(join(root, 'README.md'), 0o000);

        // Act
        const [, failure] = await files.openRaw(root, 'README.md');

        // Assert
        await chmod(join(root, 'README.md'), 0o644);
        expect(failure).toEqual(new FileNotReadableFailure('README.md'));
      },
    );

    it('sends nothing of a file that is not the one at the path once it is open', async () => {
      // Arrange
      const swapped = new SwappedFiles('src/app.ts');

      // Act
      const [file, failure] = await swapped.openRaw(root, 'README.md');

      // Assert
      expect([file, failure]).toEqual([undefined, new FileNotReadableFailure('README.md')]);
    });

    it('closes the file it opened when the path is gone by the second look', async () => {
      // Arrange
      const watched = new WatchedFiles();
      watched.onSecondLook = () => rm(join(root, 'README.md'));

      // Act
      const [file, failure] = await watched.openRaw(root, 'README.md');

      // Assert
      expect({ file, failure, closed: watched.closed }).toEqual({
        file: undefined,
        failure: new FileNotFoundFailure('README.md'),
        closed: 1,
      });
    });

    it('closes the file it opened when the disk refuses to look at it the second time', async () => {
      // Arrange
      const watched = new WatchedFiles();
      watched.onSecondLook = async () => {
        watched.refuseStat = true;
      };

      // Act
      const [file, failure] = await watched.openRaw(root, 'README.md');

      // Assert
      expect({ file, failure, closed: watched.closed }).toEqual({
        file: undefined,
        failure: new FileNotFoundFailure('README.md'),
        closed: 1,
      });
    });

    it('leaves the file open for the caller once it is handed over', async () => {
      // Arrange
      const watched = new WatchedFiles();

      // Act
      const [file] = await watched.openRaw(root, 'README.md');
      const openAtHandover = watched.closed;
      await file?.close();

      // Assert
      expect([openAtHandover, watched.closed]).toEqual([0, 1]);
    });

    it.skipIf(process.platform === 'win32')(
      'refuses, without waiting, a pipe put at the path since the first look, and closes it',
      async () => {
        // Arrange
        const swapped = new (class extends WatchedFiles {
          protected override async openFile(
            ...[absolute, flags]: Parameters<NodeWorkspaceFiles['openFile']>
          ): ReturnType<NodeWorkspaceFiles['openFile']> {
            await rm(absolute);
            await promisify(execFile)('mkfifo', [absolute]);
            return super.openFile(absolute, flags);
          }
        })();

        // Act
        const [file, failure] = await swapped.openRaw(root, 'README.md');

        // Assert
        expect({ file, failure, closed: swapped.closed }).toEqual({
          file: undefined,
          failure: new FileNotReadableFailure('README.md'),
          closed: 1,
        });
      },
    );

    it('sends nothing when the path no longer leads into the workspace once the file is open', async () => {
      // Arrange
      const swapped = new SwappedFiles('../secret.txt');

      // Act
      const [file, failure] = await swapped.openRaw(root, 'README.md');

      // Assert
      expect([file, failure]).toEqual([undefined, new InvalidPathFailure('../secret.txt')]);
    });
  });

  describe('find', () => {
    it('finds the files whose path holds every word, shortest first, outside .git and node_modules', async () => {
      // Arrange
      await mkdir(join(root, 'node_modules'));
      await writeFile(join(root, 'node_modules', 'app.ts'), '');
      await writeFile(join(root, '.git', 'app.ts'), '');
      await mkdir(join(root, 'src', 'App'));
      await writeFile(join(root, 'src', 'App', 'view.ts'), '');
      await writeFile(join(root, 'app.ts'), '');
      await writeFile(join(root, 'zapp.ts'), '');
      await writeFile(join(root, 'bapp.ts'), '');
      await symlink(join(root, 'app.ts'), join(root, 'link-app.ts'));
      await mkdir(join(root, 'locked'), { mode: 0o000 });

      // Act
      const [found] = await files.find(root, ['APP', 'ts'], 10);

      // Assert
      expect(found).toEqual({
        paths: ['app.ts', 'bapp.ts', 'zapp.ts', 'src/app.ts', 'src/App/view.ts'],
        truncated: false,
      });
    });

    it('keeps to the limit, and finds nothing in a workspace that is gone', async () => {
      // Act
      const [found] = await files.find(root, [], 1);
      const [, failure] = await files.find(join(parent, 'gone'), ['a'], 1);

      // Assert
      expect({ found, failure }).toEqual({
        found: { paths: ['README.md'], truncated: true },
        failure: new FileNotFoundFailure(''),
      });
    });
  });

  describe('changedSince', () => {
    it('lists the files changed after a moment, newest first, outside .git and node_modules', async () => {
      // Arrange
      const old = new Date('2026-01-01T00:00:00Z');
      await utimes(join(root, 'README.md'), old, old);
      await mkdir(join(root, 'node_modules'));
      await writeFile(join(root, 'node_modules', 'dep.js'), '');
      await writeFile(join(root, '.git', 'HEAD'), '');
      await writeFile(join(root, 'notes.md'), '');
      await symlink(join(root, 'notes.md'), join(root, 'link.md'));
      await mkdir(join(root, 'locked'), { mode: 0o000 });
      const newer = new Date('2026-12-02T00:00:00Z');
      await utimes(join(root, 'notes.md'), newer, newer);
      const older = new Date('2026-12-01T00:00:00Z');
      await utimes(join(root, 'src', 'app.ts'), older, older);

      // Act
      const [changed] = await files.changedSince(root, '2026-06-01T00:00:00Z', 10);

      // Assert
      expect(changed).toEqual({ paths: ['notes.md', 'src/app.ts'], truncated: false });
    });

    it('lists files changed at the same moment by their path', async () => {
      // Arrange
      const old = new Date('2026-01-01T00:00:00Z');
      await utimes(join(root, 'README.md'), old, old);
      await utimes(join(root, 'src', 'app.ts'), old, old);
      const same = new Date('2026-12-02T00:00:00Z');
      await writeFile(join(root, 'b.md'), '');
      await writeFile(join(root, 'a.md'), '');
      await utimes(join(root, 'b.md'), same, same);
      await utimes(join(root, 'a.md'), same, same);

      // Act
      const [changed] = await files.changedSince(root, '2026-06-01T00:00:00Z', 10);

      // Assert
      expect(changed).toEqual({ paths: ['a.md', 'b.md'], truncated: false });
    });

    it('keeps to the limit, and finds nothing in a workspace that is gone', async () => {
      // Act
      const [changed] = await files.changedSince(root, '2026-01-01T00:00:00Z', 1);
      const [, failure] = await files.changedSince(join(parent, 'gone'), '2026-01-01T00:00:00Z', 1);

      // Assert
      expect({ count: changed?.paths.length, truncated: changed?.truncated, failure }).toEqual({
        count: 1,
        truncated: true,
        failure: new FileNotFoundFailure(''),
      });
    });
  });

  describe('entryKind, unlink and removeEmptyFolder', () => {
    it('tells a plain file, a link and a folder apart without following the link', async () => {
      // Arrange
      await symlink(join(parent, 'secret.txt'), join(root, 'out.txt'));
      await symlink(join(root, 'src'), join(root, 'src-link'));

      // Act
      const kinds = await Promise.all(
        ['README.md', 'out.txt', 'src-link', 'src'].map(async (path) => {
          const [kind] = await files.entryKind(root, path);
          return kind;
        }),
      );

      // Assert
      expect(kinds).toEqual(['file', 'link', 'link', 'other']);
    });

    it('removes a plain file, and a link by itself, never what it points to', async () => {
      // Arrange
      await symlink(join(parent, 'secret.txt'), join(root, 'out.txt'));
      await symlink(join(root, 'src'), join(root, 'src-link'));

      // Act
      const results = await Promise.all(
        ['README.md', 'out.txt', 'src-link'].map((path) => files.unlink(root, path)),
      );

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        left: (await readdir(root)).sort(),
        secret: await readFile(join(parent, 'secret.txt'), 'utf8'),
        src: await readdir(join(root, 'src')),
      }).toEqual({
        failures: [undefined, undefined, undefined],
        left: ['.git', 'src'],
        secret: 'secret',
        src: ['app.ts'],
      });
    });

    it('never removes a folder, and says what is not there or lies outside', async () => {
      // Arrange
      await symlink(parent, join(root, 'out'));

      // Act
      const [, folder] = await files.unlink(root, 'src');
      const [, missing] = await files.unlink(root, 'nope.md');
      const [, outside] = await files.entryKind(root, 'out/secret.txt');
      const [, noName] = await files.entryKind(root, 'src/');
      const [, dots] = await files.entryKind(root, 'src/..');
      const [, backslash] = await files.unlink(root, 'src\\..\\README.md');

      // Assert
      expect({
        folder,
        missing,
        outside,
        noName,
        dots,
        backslash,
        src: await readdir(join(root, 'src')),
      }).toEqual({
        folder: new InvalidPathFailure('src'),
        missing: new FileNotFoundFailure('nope.md'),
        outside: new InvalidPathFailure('out'),
        noName: new InvalidPathFailure('src/'),
        dots: new InvalidPathFailure('src/..'),
        backslash: new InvalidPathFailure('src\\..\\README.md'),
        src: ['app.ts'],
      });
    });

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
      'says a file it may not remove cannot be removed',
      async () => {
        // Arrange
        await mkdir(join(root, 'locked'));
        await writeFile(join(root, 'locked', 'held.md'), 'held');
        await chmod(join(root, 'locked'), 0o500);

        // Act
        const [, failure] = await files.unlink(root, 'locked/held.md');

        // Assert
        expect(failure).toEqual(new FileNotReadableFailure('locked/held.md'));
      },
    );

    it('removes a folder only when it is empty, and never a link to one', async () => {
      // Arrange
      await mkdir(join(root, 'empty'));
      await symlink(join(root, 'empty'), join(root, 'empty-link'));

      // Act
      const [full] = await files.removeEmptyFolder(root, 'src');
      const [link] = await files.removeEmptyFolder(root, 'empty-link');
      const [empty] = await files.removeEmptyFolder(root, 'empty');
      const [, missing] = await files.removeEmptyFolder(root, 'empty');

      // Assert
      expect({ full, link, empty, missing, left: (await readdir(root)).sort() }).toEqual({
        full: false,
        link: false,
        empty: true,
        missing: new FileNotFoundFailure('empty'),
        left: ['.git', 'README.md', 'empty-link', 'src'],
      });
    });
  });

  describe('create, write, move and remove', () => {
    it('creates a file and a folder, writes the file, moves it and removes the folder', async () => {
      // Act
      await files.create(root, 'src/new.ts', 'file');
      await files.create(root, 'docs', 'folder');
      await files.write(root, 'src/new.ts', 'export const a = 1;\n');
      await files.move(root, 'src/new.ts', 'docs/a.ts');
      const moved = await readFile(join(root, 'docs', 'a.ts'), 'utf8');
      await files.remove(root, 'docs');
      await files.remove(root, 'README.md');

      // Assert
      expect({ moved, top: (await readdir(root)).sort() }).toEqual({
        moved: 'export const a = 1;\n',
        top: ['.git', 'src'],
      });
    });

    it('refuses to take the place of something that is there, even a link to nothing', async () => {
      // Arrange
      await symlink(join(root, 'missing'), join(root, 'dangling'));

      // Act
      const failures = [
        (await files.create(root, 'README.md', 'file'))[1],
        (await files.create(root, 'dangling', 'folder'))[1],
        (await files.move(root, 'README.md', 'src'))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new FileExistsFailure('README.md'),
        new FileExistsFailure('dangling'),
        new FileExistsFailure('src'),
      ]);
    });

    it('refuses what is not there, a folder that is not there, an empty name and the workspace itself', async () => {
      // Act
      const failures = [
        (await files.create(root, 'nowhere/new.ts', 'file'))[1],
        (await files.create(root, 'src/', 'file'))[1],
        (await files.write(root, 'src', 'x'))[1],
        (await files.move(root, 'nope.ts', 'other.ts'))[1],
        (await files.move(root, 'README.md', 'nowhere/README.md'))[1],
        (await files.remove(root, 'nope.ts'))[1],
        (await files.remove(root, ''))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new FileNotFoundFailure('nowhere'),
        new InvalidPathFailure('src/'),
        new FileNotFoundFailure('src'),
        new FileNotFoundFailure('nope.ts'),
        new FileNotFoundFailure('nowhere'),
        new FileNotFoundFailure('nope.ts'),
        new InvalidPathFailure(''),
      ]);
    });
  });
});
