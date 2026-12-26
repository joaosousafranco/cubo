import { mkdir, mkdtemp, readFile, rm, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { FakeFolders } from '../../../../test/TestSystem';
import { GitCommand } from '../../../adapters/git-command/GitCommand';
import { NodeWorkspaceFiles } from '../../../adapters/node-workspace-files/NodeWorkspaceFiles';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../models/FileNotReadableFailure';
import { MAX_ARTIFACTS, type TaskArtifact } from '../../models/Files';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidPathFailure } from '../../models/InvalidPathFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
import { WorkspaceNotFoundFailure } from '../../models/WorkspaceNotFoundFailure';
import type { GitChanges } from '../../ports/GitChanges';
import { FilesService } from './FilesService';

const models = new TestModels();

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('FilesService', () => {
  let parent: string;
  let folder: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-files-service-'));
    folder = join(parent, 'orders-api');
    await mkdir(folder);
    await git(folder, 'init', '-q', '-b', 'main');
    await git(folder, 'config', 'user.email', 'office@example.com');
    await git(folder, 'config', 'user.name', 'Office');
    await git(folder, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(folder, 'README.md'), '# Orders\n');
    await writeFile(join(folder, 'old.ts'), 'old\n');
    await git(folder, 'add', '.');
    await git(folder, 'commit', '-q', '-m', 'First');
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  const worktree = (path = folder) => ({ repository: folder, path, branch: 'office/ada' });

  async function office(floor: Partial<Floor> = {}, tasks: Task[] = []) {
    const built = testOffice({ floors: [aFloor({ path: folder, ...floor })], tasks });
    await built.journal.load();
    return built;
  }

  describe('workspaces', () => {
    it('lists the floor’s folder, then the worktree of each of its open tasks', async () => {
      // Arrange
      const built = await office({ git: { baseBranch: 'main' } }, [
        aTask({ id: 'task-1', title: 'Fix the bug', status: 'idle', worktree: worktree() }),
        aTask({ id: 'task-2', status: 'closed', worktree: worktree() }),
        aTask({ id: 'task-3', floorId: 'floor-2', status: 'idle', worktree: worktree() }),
        aTask({ id: 'task-4', status: 'idle' }),
      ]);

      // Act
      const [workspaces] = await built.filesService.workspaces('floor-1');

      // Assert
      expect(workspaces).toEqual([
        { id: 'floor', kind: 'floor', name: 'orders-api', path: folder },
        { id: 'task-1', kind: 'worktree', name: 'Fix the bug', path: folder, branch: 'office/ada' },
      ]);
    });

    it('finds no floor that is not there, or that the office cannot read', async () => {
      // Arrange
      const built = await office();
      const unreadable = await office();
      unreadable.floors.failOn('get', new StorageFailure('disk'));

      // Act
      const [, missing] = await built.filesService.workspaces('nope');
      const [, storage] = await unreadable.filesService.workspaces('floor-1');

      // Assert
      expect([missing, storage]).toEqual([
        new FloorNotFoundFailure('nope'),
        new StorageFailure('disk'),
      ]);
    });
  });

  describe('list, read and raw', () => {
    it('reads the floor’s folder and a task’s worktree', async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'closed', worktree: worktree() })]);

      // Act
      const [listing] = await built.filesService.list('floor-1', 'floor', undefined);
      const [content] = await built.filesService.read('floor-1', 'task-1', 'README.md');
      const [raw] = await built.filesService.raw('floor-1', 'floor', './README.md');
      await raw?.close();

      // Assert
      expect({
        names: listing?.entries.map((entry) => entry.name),
        content,
        raw: { path: raw?.path, size: raw?.size },
      }).toEqual({
        names: ['old.ts', 'README.md'],
        content: { kind: 'text', text: '# Orders\n', size: 9 },
        raw: { path: 'README.md', size: 9 },
      });
    });

    it('refuses a raw file whose real place is under .git, even by a link', async () => {
      // Arrange
      const built = await office();
      await symlink(join(folder, '.git'), join(folder, 'docs'));
      await symlink(join(folder, '.git', 'HEAD'), join(folder, 'head.txt'));

      // Act
      const [, throughFolder] = await built.filesService.raw('floor-1', 'floor', 'docs/HEAD');
      const [, throughFile] = await built.filesService.raw('floor-1', 'floor', 'head.txt');

      // Assert
      expect([throughFolder, throughFile]).toEqual([
        new FileNotReadableFailure('docs/HEAD'),
        new FileNotReadableFailure('head.txt'),
      ]);
    });

    it('still serves a raw file under a link to a normal folder', async () => {
      // Arrange
      const built = await office();
      await mkdir(join(folder, 'real'));
      await writeFile(join(folder, 'real', 'a.md'), 'a\n');
      await symlink(join(folder, 'real'), join(folder, 'alias'));

      // Act
      const [raw] = await built.filesService.raw('floor-1', 'floor', 'alias/a.md');
      await raw?.close();

      // Assert
      expect(raw?.path).toBe('real/a.md');
    });

    it('sends the bytes of the file it opened, in whole or in a range', async () => {
      // Arrange
      const built = await office();
      const [raw] = await built.filesService.raw('floor-1', 'floor', 'README.md');
      const text = async (start: number, end: number) => {
        const chunks: Uint8Array[] = [];
        for await (const chunk of raw?.read(start, end) ?? []) chunks.push(chunk);
        return Buffer.concat(chunks).toString();
      };

      // Act
      const [whole, part] = [await text(0, 8), await text(2, 4)];
      await raw?.close();

      // Assert
      expect([whole, part]).toEqual(['# Orders\n', 'Ord']);
    });

    it('refuses a colon in a path segment, for every way into a file', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');
      const built = await office({ git: {} });

      // Act
      const failures = [
        (await built.filesService.raw('floor-1', 'floor', 'README.md:stream'))[1],
        (await built.filesService.read('floor-1', 'floor', 'C:/x'))[1],
        (await built.filesService.move('floor-1', 'floor', 'README.md', 'a:b'))[1],
        (await built.filesService.commit('floor-1', 'floor', ['README.md:x'], 'No'))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new InvalidPathFailure('README.md:stream'),
        new InvalidPathFailure('C:/x'),
        new InvalidPathFailure('a:b'),
        new InvalidPathFailure('README.md:x'),
      ]);
    });

    it('refuses to read the text of a file under git’s folder, by its name or by a link', async () => {
      // Arrange
      const built = await office();
      await symlink(join(folder, '.git'), join(folder, 'docs'));

      // Act
      const [, byName] = await built.filesService.read('floor-1', 'floor', '.git/HEAD');
      const [, byLink] = await built.filesService.read('floor-1', 'floor', 'docs/HEAD');

      // Assert
      expect([byName, byLink]).toEqual([
        new FileNotReadableFailure('.git/HEAD'),
        new FileNotReadableFailure('docs/HEAD'),
      ]);
    });

    it.each(['.git.bak', 'foo.git', '.gitignore', '.github'])(
      'treats %s as an ordinary name: move, commit and raw, also through a link',
      async (name) => {
        // Arrange
        await writeFile(join(folder, name), 'x\n');
        await symlink(join(folder, name), join(folder, 'via.txt'));
        const built = await office({ git: {} });

        // Act
        const [direct] = await built.filesService.raw('floor-1', 'floor', name);
        const [linked] = await built.filesService.raw('floor-1', 'floor', 'via.txt');
        await direct?.close();
        await linked?.close();
        const [, moved] = await built.filesService.move(
          'floor-1',
          'floor',
          'old.ts',
          `${name}.old`,
        );
        const [, committed] = await built.filesService.commit('floor-1', 'floor', [name], 'Add');

        // Assert
        expect({ direct: direct?.path, linked: linked?.path, moved, committed }).toEqual({
          direct: name,
          linked: name,
          moved: undefined,
          committed: undefined,
        });
      },
    );

    it('refuses to read a file whose real place is under .git, even by a link, and a path that names it', async () => {
      // Arrange
      const built = await office();
      await symlink(join(folder, '.git'), join(folder, 'docs'));
      await symlink(join(folder, '.git', 'HEAD'), join(folder, 'head.txt'));

      // Act
      const failures = await Promise.all(
        ['.git/HEAD', '.GIT./HEAD', 'docs/HEAD', 'head.txt'].map(
          async (path) => (await built.filesService.read('floor-1', 'floor', path))[1],
        ),
      );

      // Assert
      expect(failures).toEqual([
        new FileNotReadableFailure('.git/HEAD'),
        new FileNotReadableFailure('.GIT./HEAD'),
        new FileNotReadableFailure('docs/HEAD'),
        new FileNotReadableFailure('head.txt'),
      ]);
    });

    it('still does not open, in this computer’s program, a file under .git', async () => {
      // Arrange
      const built = await office();
      await symlink(join(folder, '.git', 'HEAD'), join(folder, 'head.txt'));

      // Act
      const [, failure] = await built.filesService.open('floor-1', 'floor', 'head.txt');

      // Assert
      expect(failure).toEqual(new FileNotReadableFailure('head.txt'));
    });

    it.each([
      ['a stream of a file', 'README.md:stream'],
      ['a stream of a folder', '.git::$INDEX_ALLOCATION/config'],
      ['a stream named by its type', 'README.md::$DATA'],
      ['a colon in a folder', 'a:b/c.md'],
    ])('refuses %s: a colon in a name', async (_what, path) => {
      // Arrange
      const built = await office({ git: {} });

      // Act
      const failures = [
        (await built.filesService.read('floor-1', 'floor', path))[1],
        (await built.filesService.raw('floor-1', 'floor', path))[1],
        (await built.filesService.move('floor-1', 'floor', path, 'moved.md'))[1],
        (await built.filesService.move('floor-1', 'floor', 'README.md', path))[1],
        (await built.filesService.commit('floor-1', 'floor', [path], 'Message'))[1],
      ];

      // Assert
      expect(failures).toEqual(Array.from({ length: 5 }, () => new InvalidPathFailure(path)));
    });

    describe.each([['.git.bak'], ['foo.git'], ['.gitignore'], ['.github']])(
      'with the name %s, which is not git’s folder',
      (name) => {
        it('moves a file to it, and reads and sends a file called it', async () => {
          // Arrange
          const built = await office({ git: {} });

          // Act
          const [, moveFailure] = await built.filesService.move('floor-1', 'floor', 'old.ts', name);
          const [content, readFailure] = await built.filesService.read('floor-1', 'floor', name);
          const [raw, rawFailure] = await built.filesService.raw('floor-1', 'floor', name);
          await raw?.close();

          // Assert
          expect({
            failures: [moveFailure, readFailure, rawFailure],
            moved: await readFile(join(folder, name), 'utf8'),
            content,
            path: raw?.path,
          }).toEqual({
            failures: [undefined, undefined, undefined],
            moved: 'old\n',
            content: { kind: 'text', text: 'old\n', size: 4 },
            path: name,
          });
        });

        it('moves a file out of it', async () => {
          // Arrange
          const built = await office({ git: {} });
          await writeFile(join(folder, name), 'x');

          // Act
          const [, failure] = await built.filesService.move('floor-1', 'floor', name, 'plain.md');

          // Assert
          expect([failure, await readFile(join(folder, 'plain.md'), 'utf8')]).toEqual([
            undefined,
            'x',
          ]);
        });

        it('commits a file called it', async () => {
          // Arrange
          await writeFile(join(folder, name), 'x');
          const built = await office({ git: {} });

          // Act
          const [hash, failure] = await built.filesService.commit(
            'floor-1',
            'floor',
            [name],
            'Add it',
          );

          // Assert
          expect({
            failure,
            hash: typeof hash,
            tree: (await git(folder, 'ls-tree', '-r', '--name-only', 'HEAD')).split('\n'),
          }).toEqual({
            failure: undefined,
            hash: 'string',
            tree: expect.arrayContaining([name]),
          });
        });

        it('sends a file under a folder called it, by a link whose real place holds the name', async () => {
          // Arrange
          const built = await office();
          await mkdir(join(folder, name));
          await writeFile(join(folder, name, 'a.md'), 'a\n');
          await symlink(join(folder, name), join(folder, 'alias'));
          await symlink(join(folder, name, 'a.md'), join(folder, 'a-link.md'));

          // Act
          const [direct, directFailure] = await built.filesService.raw(
            'floor-1',
            'floor',
            `${name}/a.md`,
          );
          const [viaFolder, folderFailure] = await built.filesService.raw(
            'floor-1',
            'floor',
            'alias/a.md',
          );
          const [viaFile, fileFailure] = await built.filesService.raw(
            'floor-1',
            'floor',
            'a-link.md',
          );
          const [read, readFailure] = await built.filesService.read(
            'floor-1',
            'floor',
            'alias/a.md',
          );
          await Promise.all([direct?.close(), viaFolder?.close(), viaFile?.close()]);

          // Assert
          expect({
            failures: [directFailure, folderFailure, fileFailure, readFailure],
            paths: [direct?.path, viaFolder?.path, viaFile?.path],
            read,
          }).toEqual({
            failures: [undefined, undefined, undefined, undefined],
            paths: [`${name}/a.md`, `${name}/a.md`, `${name}/a.md`],
            read: { kind: 'text', text: 'a\n', size: 2 },
          });
        });
      },
    );

    it.each([
      ['.git.', '.git./config'],
      ['.git ', '.git /config'],
      ['.GIT', '.GIT/config'],
    ])('refuses the requested path with %j as a segment', async (_name, path) => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.filesService.raw('floor-1', 'floor', path);

      // Assert
      expect(failure).toEqual(new FileNotReadableFailure(path));
    });

    it('refuses a path out of the workspace, an unknown workspace and a file that is not there', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, invalid] = await built.filesService.read('floor-1', 'floor', '../secret');
      const [, workspace] = await built.filesService.list('floor-1', 'task-9', '');
      const [, floor] = await built.filesService.list('nope', 'floor', '');
      const [, missing] = await built.filesService.raw('floor-1', 'floor', 'nope.ts');

      // Assert
      expect([invalid, workspace, floor, missing]).toEqual([
        new InvalidPathFailure('../secret'),
        new WorkspaceNotFoundFailure('task-9'),
        new FloorNotFoundFailure('nope'),
        new FileNotFoundFailure('nope.ts'),
      ]);
    });
  });

  describe('create, write, rename and remove', () => {
    it('changes the files of a workspace', async () => {
      // Arrange
      const built = await office();

      // Act
      await built.filesService.create('floor-1', 'floor', 'docs', 'folder');
      await built.filesService.create('floor-1', 'floor', 'docs/notes.md', 'file');
      await built.filesService.write('floor-1', 'floor', 'docs/notes.md', '# Notes\n');
      await built.filesService.move('floor-1', 'floor', 'docs/notes.md', './docs/plan.md');
      await built.filesService.remove('floor-1', 'floor', 'old.ts');

      // Assert
      const [listing] = await built.filesService.list('floor-1', 'floor', 'docs');
      const [top] = await built.filesService.list('floor-1', 'floor', '');
      const [content] = await built.filesService.read('floor-1', 'floor', 'docs/plan.md');
      expect({
        docs: listing?.entries.map((entry) => entry.name),
        top: top?.entries.map((entry) => entry.name),
        content,
      }).toEqual({
        docs: ['plan.md'],
        top: ['docs', 'README.md'],
        content: { kind: 'text', text: '# Notes\n', size: 8 },
      });
    });

    it('never changes the workspace itself or what is in git’s folder, nor moves out of it', async () => {
      // Arrange
      const built = await office();

      // Act
      const failures = [
        (await built.filesService.remove('floor-1', 'floor', ''))[1],
        (await built.filesService.remove('floor-1', 'floor', '.git'))[1],
        (await built.filesService.write('floor-1', 'floor', '.GIT/config', 'x'))[1],
        (await built.filesService.create('floor-1', 'floor', '../x', 'file'))[1],
        (await built.filesService.move('floor-1', 'floor', 'README.md', '.git/README.md'))[1],
        (await built.filesService.move('floor-1', 'floor', 'README.md', ''))[1],
        (await built.filesService.move('floor-1', 'floor', 'README.md', '../README.md'))[1],
      ];

      // Assert
      expect(failures).toEqual([
        new InvalidPathFailure(''),
        new InvalidPathFailure('.git'),
        new InvalidPathFailure('.GIT/config'),
        new InvalidPathFailure('../x'),
        new InvalidPathFailure('.git/README.md'),
        new InvalidPathFailure(''),
        new InvalidPathFailure('../README.md'),
      ]);
    });
  });

  describe('open', () => {
    it('opens a file in this computer’s program for it', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.filesService.open('floor-1', 'floor', 'README.md');
      const [, missing] = await built.filesService.open('floor-1', 'floor', 'nope.ts');

      // Assert
      expect({ failure, missing, opened: built.opened }).toEqual({
        failure: undefined,
        missing: new FileNotFoundFailure('nope.ts'),
        opened: [{ root: folder, path: 'README.md' }],
      });
    });
  });

  describe('find', () => {
    it("finds files in the floor's folder by the words of a search, and nothing for an empty one", async () => {
      // Arrange
      const built = await office();

      // Act
      const [found] = await built.filesService.find('floor-1', '  read  ME ');
      const [empty] = await built.filesService.find('floor-1', undefined);
      const [, missing] = await built.filesService.find('nope', 'read');

      // Assert
      expect({ found, empty, missing }).toEqual({
        found: { paths: ['README.md'], truncated: false },
        empty: { paths: [], truncated: false },
        missing: new FloorNotFoundFailure('nope'),
      });
    });
  });

  describe('changes', () => {
    it('lists a git workspace’s changes, and none on a floor without git', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');
      const plain = await office();
      const withGit = await office({ git: {} });

      // Act
      const [none] = await plain.filesService.changes('floor-1', 'floor');
      const [changes] = await withGit.filesService.changes('floor-1', 'floor');
      const [, failure] = await plain.filesService.changes('floor-1', 'task-9');

      // Assert
      expect({ none, changes, failure }).toEqual({
        none: [],
        changes: [{ path: 'README.md', change: 'modified' }],
        failure: new WorkspaceNotFoundFailure('task-9'),
      });
    });
  });

  describe('commit', () => {
    const head = async () => (await git(folder, 'log', '-1', '--format=%s')).trim();

    it('commits the chosen changes and gives the hash, a rename with its old path', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await writeFile(join(folder, 'old.ts'), 'older\n');
      await git(folder, 'mv', 'old.ts', 'new.ts');
      const built = await office({ git: {} });

      // Act
      const [hash, failure] = await built.filesService.commit(
        'floor-1',
        'floor',
        ['new.ts', 'README.md', './README.md'],
        'Rename and document',
      );

      // Assert
      expect({
        failure,
        hash,
        subject: await head(),
        left: await git(folder, 'status', '--porcelain=v1'),
        tree: (await git(folder, 'ls-tree', '-r', '--name-only', 'HEAD'))
          .split('\n')
          .filter(Boolean),
      }).toEqual({
        failure: undefined,
        hash: expect.stringMatching(/^[0-9a-f]{7,}$/),
        subject: 'Rename and document',
        left: '',
        tree: ['README.md', 'new.ts'],
      });
    });

    it('commits in the worktree of a task', async () => {
      // Arrange
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      const built = await office({}, [aTask({ status: 'idle', worktree: worktree() })]);

      // Act
      const [, failure] = await built.filesService.commit(
        'floor-1',
        'task-1',
        ['notes.md'],
        'Notes',
      );

      // Assert
      expect({ failure, subject: await head() }).toEqual({ failure: undefined, subject: 'Notes' });
    });

    it('refuses a copy’s workspace and a floor without git', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');
      const copy = { taskId: 'task-1', source: folder, path: join(parent, 'copy') };
      const plain = await office({}, [aTask({ status: 'idle', copy })]);

      // Act
      const [, refused] = await plain.filesService.commit('floor-1', 'task-1', ['README.md'], 'No');
      const [, noGit] = await plain.filesService.commit('floor-1', 'floor', ['README.md'], 'No');

      // Assert
      expect({ copy: refused, noGit, subject: await head() }).toEqual({
        copy: new WorkspaceFailure(
          'A copy is not a git repository, so nothing can be committed in it.',
        ),
        noGit: new WorkspaceFailure(
          'This folder is not a git repository, so nothing can be committed in it.',
        ),
        subject: 'First',
      });
    });

    it('refuses a path that is not among the changes, git’s own folder, and an empty path', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), 'changed\n');
      const built = await office({ git: {} });

      // Act
      const results = await Promise.all(
        ['old.ts', '.git/config', '', '../x'].map(async (path) => {
          const [, failure] = await built.filesService.commit(
            'floor-1',
            'floor',
            ['README.md', path],
            'No',
          );
          return failure;
        }),
      );

      // Assert
      expect({ results, subject: await head() }).toEqual({
        results: [
          new InvalidPathFailure('old.ts'),
          new InvalidPathFailure('.git/config'),
          new InvalidPathFailure(''),
          new InvalidPathFailure('../x'),
        ],
        subject: 'First',
      });
    });

    it('fails for an unknown floor or workspace, and when git cannot be read', async () => {
      // Arrange
      const built = await office({ git: {} });
      const notRepository = await office({ git: {}, path: parent });

      // Act
      const [, floor] = await built.filesService.commit('nope', 'floor', ['a'], 'A');
      const [, workspace] = await built.filesService.commit('floor-1', 'task-9', ['a'], 'A');
      const [, git] = await notRepository.filesService.commit('floor-1', 'floor', ['a'], 'A');

      // Assert
      expect({ floor, workspace, git: git instanceof WorkspaceFailure }).toEqual({
        floor: new FloorNotFoundFailure('nope'),
        workspace: new WorkspaceNotFoundFailure('task-9'),
        git: true,
      });
    });
  });

  describe('diff', () => {
    it('compares a file with its last commit, a deleted file included', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await unlink(join(folder, 'old.ts'));
      const built = await office({}, [aTask({ status: 'idle', worktree: worktree() })]);

      // Act
      const [changed] = await built.filesService.diff('floor-1', 'task-1', 'README.md');
      const [deleted] = await built.filesService.diff('floor-1', 'task-1', 'old.ts');

      // Assert
      expect([changed, deleted]).toEqual([
        { kind: 'text', before: '# Orders\n', after: '# Orders API\n' },
        { kind: 'text', before: 'old\n', after: '' },
      ]);
    });

    it('has nothing to compare on a floor without git', async () => {
      // Arrange
      const built = await office();

      // Act
      const [diff] = await built.filesService.diff('floor-1', 'floor', 'README.md');

      // Assert
      expect(diff).toEqual({ kind: 'none' });
    });

    it('fails for a bad path or workspace, or when git fails', async () => {
      // Arrange
      const built = await office({ git: {} });
      const notRepository = await office({ git: {}, path: parent });

      // Act
      const [, invalid] = await built.filesService.diff('floor-1', 'floor', '/etc/passwd');
      const [, workspace] = await built.filesService.diff('floor-1', 'task-9', 'README.md');
      const [, gitFailure] = await notRepository.filesService.diff('floor-1', 'floor', 'README.md');

      // Assert
      expect({
        invalid,
        workspace,
        git: gitFailure instanceof WorkspaceFailure,
      }).toEqual({
        invalid: new InvalidPathFailure('/etc/passwd'),
        workspace: new WorkspaceNotFoundFailure('task-9'),
        git: true,
      });
    });

    it('fails when the file leads out of the workspace', async () => {
      // Arrange
      await writeFile(join(parent, 'secret.txt'), 'secret');
      await symlink(join(parent, 'secret.txt'), join(folder, 'secret.txt'));
      const built = await office({ git: {} });

      // Act
      const [, failure] = await built.filesService.diff('floor-1', 'floor', 'secret.txt');

      // Assert
      expect(failure).toEqual(new InvalidPathFailure('secret.txt'));
    });
  });

  describe('taskFiles', () => {
    it('lists the files a task in the floor’s folder changed since it began; a sub-task’s are its task’s', async () => {
      // Arrange
      const old = new Date('2026-01-01T00:00:00Z');
      await utimes(join(folder, 'old.ts'), old, old);
      await utimes(join(folder, 'README.md'), old, old);
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      const built = await office({}, [
        aTask({ status: 'idle', createdAt: '2026-06-01T00:00:00.000Z' }),
        aTask({
          id: 'sub-1',
          parentTaskId: 'task-1',
          status: 'idle',
          createdAt: '2026-06-01T00:00:00.000Z',
        }),
      ]);

      // Act
      const [files] = await built.filesService.taskFiles('sub-1');

      // Assert
      expect(files).toEqual({
        workspaceId: 'floor',
        files: [{ path: 'notes.md', change: 'changed' }],
        truncated: false,
      });
    });

    it('shows a file of a task’s work since its branch left the base, committed or not', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada');
      await writeFile(join(folder, 'README.md'), '# Orders API\n');
      await git(folder, 'commit', '-q', '-am', 'Rename');
      await writeFile(join(folder, 'README.md'), '# Orders API!\n');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      await unlink(join(folder, 'old.ts'));
      const built = await office({ git: { baseBranch: 'main' } }, [
        aTask({ status: 'idle', worktree: worktree() }),
        aTask({ id: 'sub-1', parentTaskId: 'task-1', status: 'idle' }),
      ]);

      // Act
      const diffs = await Promise.all([
        built.filesService.taskDiff('sub-1', 'README.md'),
        built.filesService.taskDiff('task-1', 'notes.md'),
        built.filesService.taskDiff('task-1', 'old.ts'),
      ]);

      // Assert
      expect(diffs.map(([diff]) => diff)).toEqual([
        { kind: 'text', before: '# Orders\n', after: '# Orders API!\n' },
        { kind: 'text', before: '', after: 'notes\n' },
        { kind: 'text', before: 'old\n', after: '' },
      ]);
    });

    it('shows a whole file of a task in the floor’s folder, and says why it cannot show one', async () => {
      // Arrange
      const built = await office({}, [
        aTask({ status: 'idle' }),
        aTask({ id: 'task-2', floorId: 'gone' }),
        aTask({
          id: 'task-3',
          status: 'idle',
          worktree: { ...worktree(), path: join(parent, 'gone') },
        }),
      ]);
      await writeFile(join(parent, 'secret.txt'), 'secret\n');
      await symlink(join(parent, 'secret.txt'), join(folder, 'link.txt'));

      // Act
      const [whole] = await built.filesService.taskDiff('task-1', 'README.md');
      const failures = await Promise.all([
        built.filesService.taskDiff('task-1', '../x'),
        built.filesService.taskDiff('nope', 'README.md'),
        built.filesService.taskDiff('task-2', 'README.md'),
        built.filesService.taskDiff('task-3', 'README.md'),
        built.filesService.taskDiff('task-1', 'link.txt'),
      ]);

      // Assert
      expect({ whole, failures: failures.map(([, failure]) => failure?.constructor.name) }).toEqual(
        {
          whole: { kind: 'text', before: '', after: '# Orders\n' },
          failures: [
            'InvalidPathFailure',
            'TaskNotFoundFailure',
            'FloorNotFoundFailure',
            'WorkspaceFailure',
            expect.stringMatching(/Failure$/),
          ],
        },
      );
    });

    it('lists what a task’s worktree changed since its base branch', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      const built = await office({ git: { baseBranch: 'main' } }, [
        aTask({ status: 'idle', worktree: worktree() }),
      ]);

      // Act
      const [files] = await built.filesService.taskFiles('task-1');

      // Assert
      expect(files).toEqual({
        workspaceId: 'task-1',
        files: [{ path: 'notes.md', change: 'new' }],
        truncated: false,
      });
    });

    it('reads what the branch committed once the worktree is gone, and says the list is not known when git cannot tell', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Notes');
      await git(folder, 'checkout', '-q', 'main');
      const built = await office({ git: { baseBranch: 'main' } }, [
        aTask({ status: 'closed', worktree: worktree(join(parent, 'gone')) }),
        aTask({
          id: 'task-2',
          status: 'closed',
          worktree: { ...worktree(join(parent, 'gone')), branch: 'nope' },
        }),
      ]);

      // Act
      const [committed] = await built.filesService.taskFiles('task-1');
      const [unknown] = await built.filesService.taskFiles('task-2');

      // Assert
      expect([committed, unknown]).toEqual([
        { files: [{ path: 'notes.md', change: 'new' }], truncated: false },
        { files: [], truncated: false, known: false },
      ]);
    });

    it('says the list is not known while the worktree is there but cannot be read, not what the branch committed', async () => {
      // Arrange: the branch committed nothing, and its worktree, still there, cannot be read.
      await git(folder, 'branch', 'office/ada', 'main');
      const unreadable = join(parent, 'locked');
      const built = await office({ git: { baseBranch: 'main' } }, [
        aTask({ status: 'idle', worktree: worktree(unreadable) }),
      ]);
      built.folderInspector.unreadable.add(unreadable);

      // Act
      const [files] = await built.filesService.taskFiles('task-1');

      // Assert
      expect(files).toEqual({ files: [], truncated: false, known: false });
    });

    it(`lists at most ${MAX_ARTIFACTS} files`, async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'idle', worktree: worktree() })]);
      const many: TaskArtifact[] = Array.from({ length: MAX_ARTIFACTS + 1 }, (_, i) => ({
        path: `f${i}`,
        change: 'new',
      }));
      const gitChanges: GitChanges = {
        status: async () => Ok([]),
        original: async () => Ok(undefined),
        atBase: async () => Ok(undefined),
        sinceBase: async () => Ok(many),
        commit: async () => Ok('abc1234'),
      };
      const service = new FilesService(
        built.floors,
        built.journal,
        new NodeWorkspaceFiles(models.files),
        gitChanges,
        { open: () => undefined },
        built.copies,
        models.taskLifecycle,
        models.files,
        new FakeFolders(),
      );

      // Act
      const [files] = await service.taskFiles('task-1');

      // Assert
      expect({ count: files?.files.length, truncated: files?.truncated }).toEqual({
        count: MAX_ARTIFACTS,
        truncated: true,
      });
    });

    it('finds no task, no floor, or no folder to scan', async () => {
      // Arrange
      const built = await office({}, [
        aTask({ status: 'idle' }),
        aTask({ id: 'task-2', floorId: 'gone' }),
      ]);
      const missingFolder = new FilesService(
        new InMemoryRepository<Floor>([aFloor({ path: join(parent, 'gone') })]),
        built.journal,
        new NodeWorkspaceFiles(models.files),
        {
          status: async () => Ok([]),
          original: async () => Ok(undefined),
          atBase: async () => Ok(undefined),
          sinceBase: async () => Fail(new WorkspaceFailure('x')),
          commit: async () => Ok('abc1234'),
        },
        { open: () => undefined },
        built.copies,
        models.taskLifecycle,
        models.files,
        new FakeFolders(),
      );

      // Act
      const [, task] = await built.filesService.taskFiles('nope');
      const [, floor] = await built.filesService.taskFiles('task-2');
      const [, folderGone] = await missingFolder.taskFiles('task-1');

      // Assert
      expect([task, floor, folderGone]).toEqual([
        new TaskNotFoundFailure('nope'),
        new FloorNotFoundFailure('gone'),
        new FileNotFoundFailure(''),
      ]);
    });
  });

  describe('copies', () => {
    let copyFolder: string;
    const copyOf = () => ({ taskId: 'task-1', source: folder, path: copyFolder });

    beforeEach(async () => {
      copyFolder = join(parent, 'copy');
      await mkdir(copyFolder);
      await writeFile(join(copyFolder, 'README.md'), '# Orders, copied\n');
    });

    it('lists an open task’s copy as a workspace, and reads its files', async () => {
      // Arrange
      const built = await office({}, [
        aTask({ id: 'task-1', title: 'Notes', status: 'idle', copy: copyOf() }),
      ]);

      // Act
      const [workspaces] = await built.filesService.workspaces('floor-1');
      const [file] = await built.filesService.read('floor-1', 'task-1', 'README.md');

      // Assert
      expect(workspaces).toEqual([
        { id: 'floor', kind: 'floor', name: 'orders-api', path: folder },
        { id: 'task-1', kind: 'copy', name: 'Notes', path: copyFolder },
      ]);
      expect(file).toEqual({ kind: 'text', text: '# Orders, copied\n', size: 17 });
    });

    it('lists a copy’s changes since its base, or why it cannot', async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'idle', copy: copyOf() })]);
      built.copies.changed = [
        { path: 'README.md', change: 'changed' },
        { path: 'new.md', change: 'new' },
        { path: 'old.ts', change: 'deleted' },
      ];
      const broken = await office({}, [aTask({ status: 'idle', copy: copyOf() })]);
      broken.copies.failOn('changes', 'The task’s changes could not be read: gone');

      // Act
      const [changes] = await built.filesService.changes('floor-1', 'task-1');
      const [, failure] = await broken.filesService.changes('floor-1', 'task-1');

      // Assert
      expect(changes).toEqual([
        { path: 'README.md', change: 'modified' },
        { path: 'new.md', change: 'added' },
        { path: 'old.ts', change: 'deleted' },
      ]);
      expect(failure).toEqual(new WorkspaceFailure('The task’s changes could not be read: gone'));
    });

    it('compares a copy’s file with its base, in the workspace and in the task’s work', async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'idle', copy: copyOf() })]);
      built.copies.base = { 'README.md': { kind: 'text', text: '# Orders\n', size: 9 } };

      // Act
      const [inWorkspace] = await built.filesService.diff('floor-1', 'task-1', 'README.md');
      const [inTask] = await built.filesService.taskDiff('task-1', 'README.md');

      // Assert
      const expected = { kind: 'text', before: '# Orders\n', after: '# Orders, copied\n' };
      expect([inWorkspace, inTask]).toEqual([expected, expected]);
    });

    it('fails to compare when the base cannot be read', async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'idle', copy: copyOf() })]);
      built.copies.failOn('atBase', 'no base');

      // Act
      const [, inWorkspace] = await built.filesService.diff('floor-1', 'task-1', 'README.md');
      const [, inTask] = await built.filesService.taskDiff('task-1', 'README.md');

      // Assert
      expect([inWorkspace, inTask]).toEqual([
        new WorkspaceFailure('no base'),
        new WorkspaceFailure('no base'),
      ]);
    });

    it('lists what the task changed in its copy, and says the list is not known once the copy cannot be read', async () => {
      // Arrange
      const built = await office({}, [aTask({ status: 'idle', copy: copyOf() })]);
      built.copies.changed = [{ path: 'README.md', change: 'changed' }];
      const gone = await office({}, [aTask({ status: 'closed', copy: copyOf() })]);
      gone.copies.failOn('changes', 'gone');

      // Act
      const [files] = await built.filesService.taskFiles('task-1');
      const [none] = await gone.filesService.taskFiles('task-1');

      // Assert
      expect([files, none]).toEqual([
        {
          workspaceId: 'task-1',
          files: [{ path: 'README.md', change: 'changed' }],
          truncated: false,
        },
        { files: [], truncated: false, known: false },
      ]);
    });
  });
});
