import { existsSync } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { MAX_READ_BYTES } from '../../domain/models/Files';
import { FolderAccessFailure } from '../../domain/models/FolderAccessFailure';
import { StoredIds } from '../../domain/models/StoredIds';
import {
  type CopyLimits,
  CopyTooLargeFailure,
  MAX_COPY_BYTES,
  MAX_COPY_FILES,
  type TaskCopy,
} from '../../domain/models/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { FolderSnapshot } from '../folder-snapshot/FolderSnapshot';
import { NodeTaskCopies } from './NodeTaskCopies';

const models = new TestModels();
const place = { floorId: 'floor-1', taskId: 'task-1' };

type Setup = { readonly limits?: CopyLimits; readonly platform?: NodeJS.Platform };

/** Task copies in a data folder, with other limits or on another system. */
class CopiesIn extends NodeTaskCopies {
  protected override readonly limits: CopyLimits;
  protected override readonly platform: NodeJS.Platform;

  constructor(data: string, setup: Setup = {}) {
    const errors = new FileSystemErrors();
    super(
      mock<OfficeDataFolder>({
        path: (...segments: string[]) => join(data, ...segments),
        floorPath: (floorId: string, ...segments: string[]) =>
          join(data, 'floors', floorId, ...segments),
      }),
      new FolderSnapshot(errors, models.accessRefusalCheck),
      errors,
      models.taskCopyMerge,
      models.files,
      models.accessRefusalCheck,
      models.folderAccess,
      new StoredIds(),
    );
    this.limits = setup.limits ?? { files: MAX_COPY_FILES, bytes: MAX_COPY_BYTES };
    this.platform = setup.platform ?? process.platform;
  }
}

const asRoot = process.getuid?.() === 0;

/** A copy into this path fails with this error code, as a full or locked disk would: the rest copy as they are. */
const failingCopy = vi.hoisted(() => ({ to: '', code: '' }));

/** Opening this file fails with this error code, as one another program holds would: the rest open as they are. */
const failingOpen = vi.hoisted(() => ({ path: '', code: '' }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    copyFile: async (...args: Parameters<typeof actual.copyFile>) => {
      if (args[1] === failingCopy.to)
        throw Object.assign(new Error(failingCopy.code), { code: failingCopy.code });
      return actual.copyFile(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      if (args[0] === failingOpen.path)
        throw Object.assign(new Error(failingOpen.code), { code: failingOpen.code });
      return actual.open(...args);
    },
  };
});

describe('NodeTaskCopies', () => {
  let parent: string;
  let floor: string;
  let data: string;
  let copies: NodeTaskCopies;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-copies-'));
    floor = join(parent, 'notes');
    data = join(parent, 'data');
    await mkdir(join(floor, 'src'), { recursive: true });
    await mkdir(join(floor, 'node_modules', 'left-pad'), { recursive: true });
    await mkdir(join(floor, 'docs', 'empty'), { recursive: true });
    await writeFile(join(floor, 'README.md'), 'one\ntwo\nthree\nfour\nfive\n');
    await writeFile(join(floor, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(floor, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1;\n');
    await symlink('README.md', join(floor, 'readme-link'));
    copies = new CopiesIn(data);
  });

  afterEach(async () => {
    failingCopy.to = '';
    failingOpen.path = '';
    await chmod(join(floor, 'docs'), 0o755).catch(() => undefined);
    await chmod(join(floor, 'src', 'app.ts'), 0o644).catch(() => undefined);
    await chmod(join(floor, 'src'), 0o755).catch(() => undefined);
    await chmod(join(floor, 'README.md'), 0o644).catch(() => undefined);
    await rm(parent, { recursive: true, force: true });
  });

  async function made(taskId = 'task-1'): Promise<TaskCopy> {
    const [copy, failure] = await copies.create({ ...place, taskId }, floor);
    if (failure) throw failure;
    return copy;
  }

  describe('create', () => {
    it('copies the folder into the data folder, links what tools make and keeps the base', async () => {
      // Act
      const [copy] = await copies.create(place, floor);

      // Assert
      const path = join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy', 'files');
      expect(copy).toEqual({ taskId: 'task-1', source: floor, path });
      expect(await readFile(join(path, 'README.md'), 'utf8')).toBe('one\ntwo\nthree\nfour\nfive\n');
      expect(await readFile(join(path, 'src', 'app.ts'), 'utf8')).toBe('export {};\n');
      expect(existsSync(join(path, 'docs', 'empty'))).toBe(true);
      expect(await readlink(join(path, 'readme-link'))).toBe('README.md');
      expect((await lstat(join(path, 'node_modules'))).isSymbolicLink()).toBe(true);
      expect(await readlink(join(path, 'node_modules'))).toBe(join(floor, 'node_modules'));
      expect(
        existsSync(join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy', 'base.json')),
      ).toBe(true);
    });

    it('links folders as directory junctions on Windows', async () => {
      // Arrange
      const windows = new CopiesIn(data, { platform: 'win32' });

      // Act
      const [copy] = await windows.create(place, floor);

      // Assert
      expect((await lstat(join(copy?.path ?? '', 'node_modules'))).isSymbolicLink()).toBe(true);
    });

    it('refuses a folder larger than a copy takes, and leaves nothing behind', async () => {
      // Arrange
      const small = new CopiesIn(data, { limits: { files: 1, bytes: 1000 } });

      // Act
      const [, failure] = await small.create(place, floor);

      // Assert
      expect(failure).toBeInstanceOf(CopyTooLargeFailure);
      expect(existsSync(join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy'))).toBe(false);
    });

    it.each([
      ['a task id', { ...place, taskId: '../escape' }],
      ['a floor id', { ...place, floorId: '../escape' }],
    ])('refuses %s that cannot name a folder', async (_, unsafe) => {
      // Act
      const [, failure] = await copies.create(unsafe, floor);

      // Assert
      expect(failure).toEqual(new WorkspaceFailure('That task cannot have a copy.'));
    });

    it('fails, leaving nothing behind, when the folder cannot be read', async () => {
      // Act
      const [, failure] = await copies.create(place, join(parent, 'missing'));

      // Assert
      expect(failure).toBeInstanceOf(WorkspaceFailure);
      expect(failure).toMatchObject({
        message: expect.stringMatching(/^The task’s copy could not be made: /),
      });
      expect(existsSync(join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy'))).toBe(false);
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'refuses a folder with paths it may not read, listing each once, and leaves nothing behind',
      async () => {
        // Arrange
        await chmod(join(floor, 'src', 'app.ts'), 0o000);
        await chmod(join(floor, 'docs'), 0o000);

        // Act
        const [, failure] = await copies.create(place, floor);

        // Assert
        expect(failure).toEqual(
          new FolderAccessFailure(
            floor,
            [
              { path: 'docs', at: join(floor, 'docs'), operation: 'list', code: 'EACCES' },
              {
                path: 'src/app.ts',
                at: join(floor, 'src', 'app.ts'),
                operation: 'read',
                code: 'EACCES',
              },
            ],
            process.platform === 'darwin' ? 'mac' : 'linux',
          ),
        );
        expect(failure).toHaveProperty(
          'message',
          `Cubo may not use 2 path(s) in ${floor}: ${join(floor, 'docs')}, ${join(floor, 'src', 'app.ts')}`,
        );
        expect(existsSync(join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy'))).toBe(false);
      },
    );

    it.skipIf(asRoot || process.platform === 'win32')(
      'leaves out what it may not read when asked, and never writes those paths back',
      async () => {
        // Arrange
        await chmod(join(floor, 'src', 'app.ts'), 0o000);

        // Act
        const [copy] = await copies.create(place, floor, { leaveOut: true });
        await writeFile(join(copy!.path, 'src', 'app.ts'), 'the task’s\n');
        await writeFile(join(copy!.path, 'README.md'), 'changed\n');
        const [changes] = await copies.changes(copy!);
        const [report] = await copies.accept(copy!, {});

        // Assert
        await chmod(join(floor, 'src', 'app.ts'), 0o644);
        expect({ leftOut: copy?.leftOut, changes, report }).toEqual({
          leftOut: ['src/app.ts'],
          changes: [{ path: 'README.md', change: 'changed' }],
          report: { conflicts: [], locked: [], written: 1 },
        });
        expect(await readFile(join(floor, 'src', 'app.ts'), 'utf8')).toBe('export {};\n');
      },
    );

    it.each(['EACCES', 'EIO'])(
      'fails as before when a file cannot be copied for another reason than its own access (%s)',
      async (code) => {
        // Arrange
        failingCopy.to = join(
          data,
          'floors',
          'floor-1',
          'tasks',
          'task-1',
          'copy',
          'files',
          'README.md',
        );
        failingCopy.code = code;

        // Act
        const [, failure] = await copies.create(place, floor);

        // Assert
        expect(failure).toEqual(new WorkspaceFailure(`The task’s copy could not be made: ${code}`));
      },
    );
  });

  describe('changes', () => {
    it('lists what the task added, changed and deleted in its copy, never the linked folders', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'README.md'), 'changed\n');
      await rm(join(copy.path, 'src', 'app.ts'));
      await writeFile(join(copy.path, 'src', 'new.ts'), 'new\n');
      await writeFile(join(floor, 'node_modules', 'left-pad', 'index.js'), 'changed\n');

      // Act
      const [changes] = await copies.changes(copy);

      // Assert
      expect(changes).toEqual([
        { path: 'README.md', change: 'changed' },
        { path: 'src/app.ts', change: 'deleted' },
        { path: 'src/new.ts', change: 'new' },
      ]);
    });

    it('fails once the copy is gone', async () => {
      // Arrange
      const copy = await made();
      await copies.remove(copy);

      // Act
      const [, failure] = await copies.changes(copy);

      // Assert
      expect(failure?.message).toMatch(/^The task’s changes could not be read: /);
    });
  });

  describe('atBase', () => {
    it('reads a file as the task began, nothing for a file it did not have, and the size of one it did not keep', async () => {
      // Arrange
      await writeFile(join(floor, 'big.log'), 'x'.repeat(MAX_READ_BYTES + 1));
      const copy = await made();
      await writeFile(join(copy.path, 'README.md'), 'changed\n');

      // Act
      const [readme] = await copies.atBase(copy, 'README.md');
      const [missing] = await copies.atBase(copy, 'nothing.md');
      const [big] = await copies.atBase(copy, 'big.log');

      // Assert
      expect(readme).toEqual({ kind: 'text', text: 'one\ntwo\nthree\nfour\nfive\n', size: 24 });
      expect(missing).toBeUndefined();
      expect(big).toEqual({ kind: 'tooLarge', size: MAX_READ_BYTES + 1 });
    });

    it('fails once the copy is gone', async () => {
      // Arrange
      const copy = await made();
      await copies.remove(copy);

      // Act
      const [, failure] = await copies.atBase(copy, 'README.md');

      // Assert
      expect(failure?.message).toMatch(/^The file as the task began could not be read: /);
    });
  });

  describe('accept', () => {
    it('writes what the floor kept as it was: changed, new, deleted and relinked files', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'src', 'app.ts'), 'export const app = 1;\n');
      await mkdir(join(copy.path, 'src', 'deep'));
      await writeFile(join(copy.path, 'src', 'deep', 'new.ts'), 'new\n');
      await rm(join(copy.path, 'README.md'));
      await rm(join(copy.path, 'readme-link'));
      await symlink('src/app.ts', join(copy.path, 'readme-link'));

      // Act
      const [report] = await copies.accept(copy, {});

      // Assert
      expect(report).toEqual({ conflicts: [], locked: [], written: 4 });
      expect(await readFile(join(floor, 'src', 'app.ts'), 'utf8')).toBe('export const app = 1;\n');
      expect(await readFile(join(floor, 'src', 'deep', 'new.ts'), 'utf8')).toBe('new\n');
      expect(existsSync(join(floor, 'README.md'))).toBe(false);
      expect(await readlink(join(floor, 'readme-link'))).toBe('src/app.ts');
    });

    it('merges a file both changed on different lines and skips one already the same', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'README.md'), 'ONE\ntwo\nthree\nfour\nfive\n');
      await writeFile(join(floor, 'README.md'), 'one\ntwo\nthree\nfour\nFIVE\n');
      await writeFile(join(copy.path, 'src', 'app.ts'), 'same\n');
      await writeFile(join(floor, 'src', 'app.ts'), 'same\n');

      // Act
      const [report] = await copies.accept(copy, {});

      // Assert
      expect(report).toEqual({ conflicts: [], locked: [], written: 1 });
      expect(await readFile(join(floor, 'README.md'), 'utf8')).toBe(
        'ONE\ntwo\nthree\nfour\nFIVE\n',
      );
    });

    it('writes nothing while files conflict, and lists why', async () => {
      // Arrange
      await writeFile(join(floor, 'big.log'), 'x'.repeat(MAX_READ_BYTES + 1));
      await writeFile(join(floor, 'odd.txt'), Buffer.from([0x61, 0xff, 0x62]));
      await writeFile(join(floor, 'image.bin'), Buffer.from([1, 0, 2]));
      const copy = await made();
      await writeFile(join(copy.path, 'image.bin'), Buffer.from([1, 0, 3]));
      await writeFile(join(floor, 'image.bin'), Buffer.from([1, 0, 4]));
      await writeFile(join(copy.path, 'added.txt'), 'mine\n');
      await writeFile(join(floor, 'added.txt'), 'theirs\n');
      await writeFile(join(copy.path, 'README.md'), 'one\nTWO\nthree\nfour\nfive\n');
      await writeFile(join(floor, 'README.md'), 'one\n2\nthree\nfour\nfive\n');
      await rm(join(copy.path, 'src', 'app.ts'));
      await writeFile(join(floor, 'src', 'app.ts'), 'changed here\n');
      await writeFile(join(copy.path, 'big.log'), 'y'.repeat(MAX_READ_BYTES + 2));
      await writeFile(join(floor, 'big.log'), 'z');
      await writeFile(join(copy.path, 'odd.txt'), Buffer.from([0x61, 0xfe, 0x62]));
      await writeFile(join(floor, 'odd.txt'), 'plain');
      await rm(join(copy.path, 'readme-link'));
      await symlink('src', join(copy.path, 'readme-link'));
      await rm(join(floor, 'readme-link'));
      await symlink('docs', join(floor, 'readme-link'));
      await writeFile(join(copy.path, 'src', 'new.ts'), 'taken\n');

      // Act
      const [report] = await copies.accept(copy, {});

      // Assert
      expect(report).toEqual({
        conflicts: [
          { path: 'README.md', kind: 'lines' },
          { path: 'added.txt', kind: 'lines' },
          { path: 'big.log', kind: 'whole' },
          { path: 'image.bin', kind: 'whole' },
          { path: 'odd.txt', kind: 'whole' },
          { path: 'readme-link', kind: 'whole' },
          { path: 'src/app.ts', kind: 'deleted' },
        ],
        locked: [],
        written: 0,
      });
      expect(await readFile(join(floor, 'README.md'), 'utf8')).toBe('one\n2\nthree\nfour\nfive\n');
      expect(existsSync(join(floor, 'src', 'new.ts'))).toBe(false);
    });

    it('follows the user’s picks for the files that conflict', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'README.md'), 'mine\n');
      await writeFile(join(floor, 'README.md'), 'theirs\n');
      await writeFile(join(copy.path, 'src', 'app.ts'), 'mine\n');
      await writeFile(join(floor, 'src', 'app.ts'), 'theirs\n');

      // Act
      const [report] = await copies.accept(copy, { 'README.md': 'task', 'src/app.ts': 'floor' });

      // Assert
      expect(report).toEqual({ conflicts: [], locked: [], written: 1 });
      expect(await readFile(join(floor, 'README.md'), 'utf8')).toBe('mine\n');
      expect(await readFile(join(floor, 'src', 'app.ts'), 'utf8')).toBe('theirs\n');
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'writes nothing while a file it would write may not be written, and says how to give it access',
      async () => {
        // Arrange
        const copy = await made();
        await writeFile(join(copy.path, 'README.md'), 'changed\n');
        await writeFile(join(copy.path, 'src', 'app.ts'), 'changed\n');
        await chmod(join(floor, 'README.md'), 0o444);

        // Act
        const [report] = await copies.accept(copy, {});

        // Assert
        const system = process.platform === 'darwin' ? 'mac' : 'linux';
        const readme = join(floor, 'README.md');
        expect(report).toEqual({
          conflicts: [],
          locked: [],
          refused: {
            folder: floor,
            paths: [readme],
            more: 0,
            system,
            fix: `sudo chown -R "$USER" '${readme}' && sudo chmod -R u+rwX '${readme}'`,
          },
          written: 0,
        });
        expect(await readFile(join(floor, 'src', 'app.ts'), 'utf8')).toBe('export {};\n');
      },
    );

    it.each([
      ['EBUSY', 'linux', 'locked'],
      ['EPERM', 'win32', 'locked'],
      ['EPERM', 'linux', 'refused'],
      ['EACCES', 'win32', 'refused'],
    ] as const)('takes %s on %s for a file that is %s', async (code, platform, block) => {
      // Arrange
      const on = new CopiesIn(data, { platform });
      const [copy] = await on.create(place, floor);
      await writeFile(join(copy!.path, 'README.md'), 'changed\n');
      failingOpen.path = join(floor, 'README.md');
      failingOpen.code = code;

      // Act
      const [report] = await on.accept(copy!, {});

      // Assert
      expect({ locked: report?.locked, refused: report?.refused?.paths }).toEqual(
        block === 'locked'
          ? { locked: ['README.md'], refused: undefined }
          : { locked: [], refused: [join(floor, 'README.md')] },
      );
    });

    it('writes the others when a file turns out held by another program only as it is written', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'src', 'new.ts'), 'new\n');
      await writeFile(join(copy.path, 'README.md'), 'changed\n');
      failingCopy.to = join(floor, 'src', 'new.ts');
      failingCopy.code = 'EBUSY';

      // Act
      const [report] = await copies.accept(copy, {});

      // Assert
      expect(report).toEqual({ conflicts: [], locked: ['src/new.ts'], written: 1 });
      expect(await readFile(join(floor, 'README.md'), 'utf8')).toBe('changed\n');
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'reports a file that turns out not writable only as it is written, and writes the others',
      async () => {
        // Arrange
        const copy = await made();
        await writeFile(join(copy.path, 'src', 'new.ts'), 'new\n');
        await writeFile(join(copy.path, 'README.md'), 'changed\n');
        await chmod(join(floor, 'src'), 0o555);

        // Act
        const [report] = await copies.accept(copy, {});

        // Assert
        expect({
          locked: report?.locked,
          refused: report?.refused?.paths,
          written: report?.written,
        }).toEqual({
          locked: [],
          refused: [join(floor, 'src', 'new.ts')],
          written: 1,
        });
        expect(await readFile(join(floor, 'README.md'), 'utf8')).toBe('changed\n');
      },
    );

    it.skipIf(asRoot || process.platform === 'win32')(
      'offers no fix for a file it may not write that is a link, or reached through one that leads out of the floor',
      async () => {
        // Arrange
        const outside = join(parent, 'outside');
        await mkdir(outside);
        await writeFile(join(outside, 'target.md'), 'theirs\n');
        await writeFile(join(outside, 'app.ts'), 'export {};\n');
        await symlink(join(outside, 'target.md'), join(floor, 'linked.md'));
        const copy = await made();
        await rm(join(copy.path, 'linked.md'));
        await writeFile(join(copy.path, 'linked.md'), 'mine\n');
        await writeFile(join(copy.path, 'src', 'app.ts'), 'mine\n');
        await rm(join(floor, 'src'), { recursive: true });
        await symlink(outside, join(floor, 'src'));
        await chmod(join(outside, 'target.md'), 0o444);
        await chmod(join(outside, 'app.ts'), 0o444);

        // Act
        const [report] = await copies.accept(copy, {});

        // Assert
        await chmod(join(outside, 'target.md'), 0o644);
        await chmod(join(outside, 'app.ts'), 0o644);
        expect(report?.refused).toEqual({
          folder: floor,
          paths: [join(floor, 'linked.md'), join(floor, 'src', 'app.ts')],
          more: 0,
          system: process.platform === 'darwin' ? 'mac' : 'linux',
        });
      },
    );

    it.skipIf(asRoot || process.platform === 'win32')(
      'gives the fix for the folder a new file may not be made in',
      async () => {
        // Arrange
        const copy = await made();
        await mkdir(join(copy.path, 'src', 'deep'));
        await writeFile(join(copy.path, 'src', 'deep', 'new.md'), 'new\n');
        await chmod(join(floor, 'src'), 0o555);

        // Act
        const [report] = await copies.accept(copy, {});

        // Assert
        const path = join(floor, 'src', 'deep', 'new.md');
        const src = join(floor, 'src');
        expect(report?.refused).toMatchObject({
          paths: [path],
          fix: `sudo chown -R "$USER" '${src}' && sudo chmod -R u+rwX '${src}'`,
        });
      },
    );

    it.skipIf(asRoot || process.platform === 'win32').each([25, 300])(
      'gives a fix that covers all %i files it may not write, not only those listed: the folder they share',
      async (count) => {
        // Arrange
        const gen = join(floor, 'src', 'gen');
        await mkdir(gen);
        const names = Array.from({ length: count }, (_, index) => `${index}.ts`);
        for (const name of names) await writeFile(join(gen, name), 'old\n');
        const copy = await made();
        for (const name of names) {
          await writeFile(join(copy.path, 'src', 'gen', name), 'new\n');
          await chmod(join(gen, name), 0o444);
        }

        // Act
        const [report] = await copies.accept(copy, {});

        // Assert
        expect({
          listed: report?.refused?.paths.length,
          more: report?.refused?.more,
          fix: report?.refused?.fix,
          shared: report?.refused?.shared,
        }).toEqual({
          listed: 20,
          more: count - 20,
          fix: `sudo chown -R "$USER" '${gen}' && sudo chmod -R u+rwX '${gen}'`,
          shared: gen,
        });
      },
    );

    it('offers no fix, and still reports, for a file it may not write that is a link leading nowhere', async () => {
      // Arrange
      await symlink(join(parent, 'gone.md'), join(floor, 'dangling.md'));
      const copy = await made();
      await rm(join(copy.path, 'dangling.md'));
      await writeFile(join(copy.path, 'dangling.md'), 'mine\n');
      failingOpen.path = join(floor, 'dangling.md');
      failingOpen.code = 'EACCES';

      // Act
      const [report, failure] = await copies.accept(copy, {});

      // Assert
      expect({ failure, refused: report?.refused }).toEqual({
        failure: undefined,
        refused: {
          folder: floor,
          paths: [join(floor, 'dangling.md')],
          more: 0,
          system:
            process.platform === 'win32'
              ? 'windows'
              : process.platform === 'darwin'
                ? 'mac'
                : 'linux',
        },
      });
    });

    it('fails when writing goes wrong for another reason', async () => {
      // Arrange
      const copy = await made();
      await writeFile(join(copy.path, 'src', 'new.ts'), 'new\n');
      await rm(join(floor, 'src'), { recursive: true });
      await writeFile(join(floor, 'src'), 'a file where the folder was');

      // Act
      const [, failure] = await copies.accept(copy, {});

      // Assert
      expect(failure?.message).toMatch(/^The task’s changes could not be accepted: /);
    });
  });

  describe('remove', () => {
    it('deletes the copy and leaves the floor’s linked folders', async () => {
      // Arrange
      const copy = await made();

      // Act
      const [, failure] = await copies.remove(copy);

      // Assert
      expect(failure).toBeUndefined();
      expect(existsSync(join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'copy'))).toBe(false);
      expect(existsSync(join(floor, 'node_modules', 'left-pad', 'index.js'))).toBe(true);
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'fails when the copy cannot be deleted',
      async () => {
        // Arrange
        const copy = await made();
        await chmod(join(copy.path, 'src'), 0o555);

        // Act
        const [, failure] = await copies.remove(copy);
        await chmod(join(copy.path, 'src'), 0o755);

        // Assert
        expect(failure?.message).toMatch(/^The task’s copy could not be removed: /);
      },
    );
  });
});
