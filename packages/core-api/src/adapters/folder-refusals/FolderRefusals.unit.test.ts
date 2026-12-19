import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_LISTED_PATHS } from '@cubo/contract/kernel/FolderAccess';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { FolderAccessFailure } from '../../domain/models/FolderAccessFailure';
import { StoredIds } from '../../domain/models/StoredIds';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { FolderSnapshot } from '../folder-snapshot/FolderSnapshot';
import { NodeTaskCopies } from '../node-task-copies/NodeTaskCopies';

const models = new TestModels();
const place = { floorId: 'floor-1', taskId: 'task-1' };

/**
 * The file system's refusals, made by the file system calls themselves: these tests do not depend on file modes, so they
 * run the same as root, on Windows and on any file system. (The tests that change real modes sit beside the code.)
 */
type Call = 'readdir' | 'lstat' | 'copyFile' | 'access';
const faults = vi.hoisted(() => new Map<string, string>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const fail = (call: Call, path: unknown): void => {
    const code = typeof path === 'string' ? faults.get(`${call}:${path}`) : undefined;
    if (code) throw Object.assign(new Error(`${code}: ${call} ${String(path)}`), { code });
  };
  return {
    ...actual,
    readdir: async (...args: Parameters<typeof actual.readdir>) => {
      fail('readdir', args[0]);
      return actual.readdir(...args);
    },
    lstat: async (...args: Parameters<typeof actual.lstat>) => {
      fail('lstat', args[0]);
      return actual.lstat(...args);
    },
    copyFile: async (...args: Parameters<typeof actual.copyFile>) => {
      fail('copyFile', args[0]);
      return actual.copyFile(...args);
    },
    access: async (...args: Parameters<typeof actual.access>) => {
      fail('access', args[0]);
      return actual.access(...args);
    },
  };
});

function refuse(call: Call, path: string, code = 'EACCES'): void {
  faults.set(`${call}:${path}`, code);
}

describe('refused paths, whoever runs the office', () => {
  let parent: string;
  let floor: string;
  let data: string;
  const snapshot = new FolderSnapshot(new FileSystemErrors(), models.accessRefusalCheck);
  let copies: NodeTaskCopies;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-refusals-'));
    floor = join(parent, 'notes');
    data = join(parent, 'data');
    await mkdir(join(floor, 'src'), { recursive: true });
    await mkdir(join(floor, 'private', 'deep'), { recursive: true });
    await writeFile(join(floor, 'README.md'), 'one\n');
    await writeFile(join(floor, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(floor, 'private', 'deep', 'key.pem'), 'secret\n');
    copies = new NodeTaskCopies(
      mock<OfficeDataFolder>({
        path: (...segments: string[]) => join(data, ...segments),
        floorPath: (floorId: string, ...segments: string[]) =>
          join(data, 'floors', floorId, ...segments),
      }),
      snapshot,
      new FileSystemErrors(),
      models.taskCopyMerge,
      models.files,
      models.accessRefusalCheck,
      models.folderAccess,
      new StoredIds(),
    );
  });

  afterEach(async () => {
    faults.clear();
    await rm(parent, { recursive: true, force: true });
  });

  describe('scan', () => {
    it.each(['EACCES', 'EPERM'])(
      'sets a file refused with %s aside and goes on with the others',
      async (code) => {
        // Arrange
        refuse('lstat', join(floor, 'src', 'app.ts'), code);

        // Act
        const [scan] = await snapshot.scan(floor, { files: 10, bytes: 1000 });

        // Assert
        expect({
          files: scan?.files.map((file) => file.path).sort(),
          refused: scan?.refused,
        }).toEqual({
          files: ['README.md', 'private/deep/key.pem'],
          refused: [
            { path: 'src/app.ts', at: join(floor, 'src', 'app.ts'), operation: 'read', code },
          ],
        });
      },
    );

    it('reports a folder it may not list once, and does not enter it', async () => {
      // Arrange
      refuse('readdir', join(floor, 'private'));

      // Act
      const [scan] = await snapshot.scan(floor, { files: 10, bytes: 1000 });

      // Assert
      expect({
        files: scan?.files.map((file) => file.path).sort(),
        refused: scan?.refused,
      }).toEqual({
        files: ['README.md', 'src/app.ts'],
        refused: [
          { path: 'private', at: join(floor, 'private'), operation: 'list', code: 'EACCES' },
        ],
      });
      expect(scan?.folders).toEqual(['private', 'src']);
    });

    it('does not set aside an error that is not a refusal: the walk fails', async () => {
      // Arrange
      refuse('lstat', join(floor, 'README.md'), 'EIO');

      // Act
      const scanning = snapshot.scan(floor, { files: 10, bytes: 1000 });

      // Assert
      await expect(scanning).rejects.toMatchObject({ code: 'EIO' });
    });

    it('does not treat a file that vanished while it walked as refused', async () => {
      // Arrange
      refuse('lstat', join(floor, 'README.md'), 'ENOENT');

      // Act
      const scanning = snapshot.scan(floor, { files: 10, bytes: 1000 });

      // Assert
      await expect(scanning).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('reports every one of 300 refused files, each once', async () => {
      // Arrange
      await mkdir(join(floor, 'many'));
      const names = Array.from(
        { length: 300 },
        (_, index) => `f${String(index).padStart(3, '0')}.txt`,
      );
      for (const name of names) {
        await writeFile(join(floor, 'many', name), 'x');
        refuse('lstat', join(floor, 'many', name));
      }

      // Act
      const [scan] = await snapshot.scan(floor, { files: 1000, bytes: 100_000 });

      // Assert
      expect(scan?.refused.map((each) => each.path).sort()).toEqual(
        names.map((name) => `many/${name}`),
      );
      expect(scan?.files.map((file) => file.path).sort()).toEqual([
        'README.md',
        'private/deep/key.pem',
        'src/app.ts',
      ]);
    });
  });

  describe('walk', () => {
    it.each(['EACCES', 'EPERM'])(
      'fails a whole walk, which has nowhere to set a path refused with %s aside',
      async (code) => {
        // Arrange
        refuse('readdir', join(floor, 'private'), code);

        // Act
        const walking = snapshot.walk(floor);

        // Assert
        await expect(walking).rejects.toMatchObject({ code });
      },
    );
  });

  describe('NodeTaskCopies.create', () => {
    it('refuses the folder listing all 300 refused files, so the question can count what it does not list', async () => {
      // Arrange
      await mkdir(join(floor, 'many'));
      for (let index = 0; index < 300; index++) {
        const file = join(floor, 'many', `f${index}.txt`);
        await writeFile(file, 'x');
        refuse('lstat', file);
      }

      // Act
      const [, failure] = await copies.create(place, floor);

      // Assert
      expect(failure).toBeInstanceOf(FolderAccessFailure);
      const refusals = failure instanceof FolderAccessFailure ? failure.refusals : [];
      expect({
        refused: refusals.length,
        listed: MAX_LISTED_PATHS,
        more: refusals.length - MAX_LISTED_PATHS,
      }).toEqual({
        refused: 300,
        listed: 20,
        more: 280,
      });
    });

    it('leaves out all 300 of them when asked, and lists each', async () => {
      // Arrange
      await mkdir(join(floor, 'many'));
      for (let index = 0; index < 300; index++) {
        const file = join(floor, 'many', `f${index}.txt`);
        await writeFile(file, 'x');
        refuse('lstat', file);
      }

      // Act
      const [copy, failure] = await copies.create(place, floor, { leaveOut: true });

      // Assert
      expect(failure).toBeUndefined();
      expect(copy?.leftOut).toHaveLength(300);
    });

    it('is refused again while the access is not given, leaving nothing behind, and copies once it is', async () => {
      // Arrange
      const file = join(floor, 'src', 'app.ts');
      refuse('lstat', file);

      // Act
      const first = await copies.create(place, floor);
      const second = await copies.create(place, floor);
      faults.clear();
      const third = await copies.create(place, floor);

      // Assert
      expect([first[1], second[1]]).toEqual([
        expect.objectContaining({ refusals: [expect.objectContaining({ path: 'src/app.ts' })] }),
        expect.objectContaining({ refusals: [expect.objectContaining({ path: 'src/app.ts' })] }),
      ]);
      expect(first[1]).toBeInstanceOf(FolderAccessFailure);
      expect(second[1]).toBeInstanceOf(FolderAccessFailure);
      expect(third[1]).toBeUndefined();
      expect(third[0]?.leftOut).toBeUndefined();
    });

    it.each(['EACCES', 'EPERM'])(
      'sets aside a file that became unreadable between the walk and its copy (%s), as a refusal of its own',
      async (code) => {
        // Arrange
        const from = join(floor, 'src', 'app.ts');
        refuse('copyFile', from, code);
        refuse('access', from);

        // Act
        const [, failure] = await copies.create(place, floor);

        // Assert
        expect(failure).toEqual(
          new FolderAccessFailure(
            floor,
            [{ path: 'src/app.ts', at: from, operation: 'read', code }],
            expect.any(String),
          ),
        );
      },
    );

    it('fails, rather than asks, when a copy is refused in the office’s own folder where the file is readable', async () => {
      // Arrange
      refuse('copyFile', join(floor, 'src', 'app.ts'), 'EPERM');

      // Act
      const [, failure] = await copies.create(place, floor);

      // Assert
      expect(failure).toEqual(
        new WorkspaceFailure(
          `The task’s copy could not be made: EPERM: copyFile ${join(floor, 'src', 'app.ts')}`,
        ),
      );
    });
  });
});
