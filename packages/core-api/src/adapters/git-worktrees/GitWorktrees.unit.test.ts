import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestModels } from '../../../test/TestModels';

import { FolderAccessFailure } from '../../domain/models/FolderAccessFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { GitCommand } from '../git-command/GitCommand';
import { NodeFolderInspector } from '../node-folder-inspector/NodeFolderInspector';
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';
import { GitWorktrees } from './GitWorktrees';

const models = new TestModels();

/** Git as another program: a missing one, or a script that answers as the test needs. */
class ProgramGit extends GitCommand {
  constructor(protected override readonly program: string) {
    super();
  }
}

class LinuxWorktrees extends GitWorktrees {
  protected override readonly platform = 'linux';
}

const inspector = (program = 'git') =>
  new NodeFolderInspector(
    new ProgramGit(program),
    new FileSystemErrors(),
    models.accessRefusalCheck,
    models.folderAccess,
  );

const asRoot = process.getuid?.() === 0;

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

async function repository(parent: string, branch = 'main') {
  const folder = join(parent, 'orders-api');
  await mkdir(folder);
  await git(folder, 'init', '-q', '-b', branch);
  await git(folder, 'config', 'user.email', 'office@example.com');
  await git(folder, 'config', 'user.name', 'Office');
  await git(folder, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(folder, 'README.md'), '# Orders\n');
  await git(folder, 'add', '.');
  await git(folder, 'commit', '-q', '-m', 'First');
  return folder;
}

describe('git workspaces', () => {
  let parent: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-git-'));
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  describe('NodeFolderInspector.repository', () => {
    it('knows the top of a repository and the branch it is on', async () => {
      // Arrange
      const folder = await repository(parent, 'trunk');

      // Act
      const git = await inspector().repository(folder);

      // Assert
      expect(git).toEqual({ baseBranch: 'trunk' });
    });

    it('knows a repository on no branch', async () => {
      // Arrange
      const folder = await repository(parent);
      await git(folder, 'checkout', '-q', '--detach');

      // Act
      const result = await inspector().repository(folder);

      // Assert
      expect(result).toEqual({});
    });

    it('does not take a plain folder or a folder inside a repository for one', async () => {
      // Arrange
      const folder = await repository(parent);
      const inside = join(folder, 'src');
      await mkdir(inside);
      const plain = join(parent, 'plain');
      await mkdir(plain);

      // Act
      const results = await Promise.all(
        [inside, plain].map((path) => inspector().repository(path)),
      );

      // Assert
      expect(results).toEqual([undefined, undefined]);
    });

    it('does not take a folder for a repository when git cannot run', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const result = await inspector('no-such-git-xp').repository(folder);

      // Assert
      expect(result).toBeUndefined();
    });
  });

  describe('GitWorktrees.tidy', () => {
    it('removes the folder of worktrees once git has forgotten them all', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );
      const [made] = await worktrees.create(
        folder,
        { slug: 'ada-1', branch: 'office/ada-1' },
        undefined,
      );
      await rm(made!.path, { recursive: true, force: true });

      // Act
      await worktrees.tidy(folder);

      // Assert
      expect(existsSync(`${folder}.worktrees`)).toBe(false);
    });

    it('keeps a worktree that is still there, with its work', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );
      const [made] = await worktrees.create(
        folder,
        { slug: 'ada-1', branch: 'office/ada-1' },
        undefined,
      );
      await writeFile(join(made!.path, 'notes.md'), 'unsaved work\n');

      // Act
      await worktrees.tidy(folder);

      // Assert
      expect(existsSync(join(made!.path, 'notes.md'))).toBe(true);
    });
  });

  describe('GitWorktrees', () => {
    it('makes a worktree next to the repository on a new branch, and removes it keeping the branch', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );
      const [worktree] = await worktrees.create(
        folder,
        { slug: 'ada-1', branch: 'office/ada-1' },
        'main',
      );
      const created = existsSync(join(worktree!.path, 'README.md'));
      const sameStart =
        (await git(worktree!.path, 'rev-parse', 'HEAD')) ===
        (await git(folder, 'rev-parse', 'main'));

      // Act
      const [, failure] = await worktrees.remove(worktree!);

      // Assert
      expect({
        worktree,
        sameStart,
        created,
        failure,
        gone: existsSync(worktree!.path),
        branches: (await git(folder, 'branch', '--list', 'office/*')).trim(),
      }).toEqual({
        worktree: {
          repository: folder,
          path: join(parent, 'orders-api.worktrees', 'ada-1'),
          branch: 'office/ada-1',
        },
        sameStart: true,
        created: true,
        failure: undefined,
        gone: false,
        branches: 'office/ada-1',
      });
    });

    it('ignores the office’s scratch in .cubo in a new worktree, not its apps, unless the repository has its own ignore file there', async () => {
      // Arrange
      const folder = await repository(parent);
      await mkdir(join(parent, 'tracked'));
      const tracked = await repository(join(parent, 'tracked'));
      await mkdir(join(tracked, '.cubo'));
      await writeFile(join(tracked, '.cubo', '.gitignore'), 'attachments/\n');
      await git(tracked, 'add', '.');
      await git(tracked, 'commit', '-q', '-m', 'Ignore attachments');
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );

      // Act
      const [made] = await worktrees.create(folder, { slug: 'ada', branch: 'office/ada' }, 'main');
      const [own] = await worktrees.create(tracked, { slug: 'rui', branch: 'office/rui' }, 'main');
      for (const worktree of [made!, own!]) {
        for (const [where, name] of [
          ['scripts', 'count.sh'],
          ['attachments', 'notes.txt'],
          ['apps/board', 'APP.md'],
        ] as const) {
          await mkdir(join(worktree.path, '.cubo', where), { recursive: true });
          await writeFile(join(worktree.path, '.cubo', where, name), 'text\n');
        }
      }

      // Assert
      expect({
        ignore: await readFile(join(made!.path, '.cubo', '.gitignore'), 'utf8'),
        status: (await git(made!.path, 'status', '--porcelain', '--untracked-files=all')).trim(),
        kept: await readFile(join(own!.path, '.cubo', '.gitignore'), 'utf8'),
      }).toEqual({
        ignore: 'attachments/\nscripts/\nproposals/\n.gitignore\n',
        status: '?? .cubo/apps/board/APP.md',
        kept: 'attachments/\n',
      });
    });

    it('leaves an old ignore file of only * that the repository tracks in a new worktree: it is the repository’s choice', async () => {
      // Arrange
      const folder = await repository(parent);
      await mkdir(join(folder, '.cubo'));
      await writeFile(join(folder, '.cubo', '.gitignore'), '*\n\n');
      await git(folder, 'add', '--force', '.cubo/.gitignore');
      await git(folder, 'commit', '-q', '-m', 'Old office ignore');
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );

      // Act
      const [made] = await worktrees.create(folder, { slug: 'ada', branch: 'office/ada' }, 'main');

      // Assert: the worktree is as the repository keeps it, with nothing to commit.
      expect({
        ignore: await readFile(join(made!.path, '.cubo', '.gitignore'), 'utf8'),
        status: await git(made!.path, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ ignore: '*\n\n', status: '' });
    });

    it.skipIf(process.platform === 'win32')(
      'writes nothing through a .cubo the repository keeps as a link',
      async () => {
        // Arrange
        const folder = await repository(parent);
        const elsewhere = join(parent, 'elsewhere');
        await mkdir(elsewhere);
        await symlink(elsewhere, join(folder, '.cubo'));
        await git(folder, 'add', '.');
        await git(folder, 'commit', '-q', '-m', 'Link');

        // Act
        const [worktree] = await new GitWorktrees(
          new GitCommand(),
          new FileSystemErrors(),
          models.accessRefusalCheck,
          models.folderAccess,
          new OfficeIgnoreFile(new GitCommand()),
        ).create(folder, { slug: 'ada', branch: 'office/ada' }, 'main');

        // Assert
        expect({
          made: worktree?.branch,
          written: existsSync(join(elsewhere, '.gitignore')),
        }).toEqual({ made: 'office/ada', written: false });
      },
    );

    it('starts from the repository’s HEAD without a base branch', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const [worktree] = await new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      ).create(folder, { slug: 'ada-2', branch: 'office/ada-2' }, undefined);

      // Assert
      expect({
        made: existsSync(join(worktree!.path, 'README.md')),
        start: await git(worktree!.path, 'rev-parse', 'HEAD'),
      }).toEqual({ made: true, start: await git(folder, 'rev-parse', 'HEAD') });
    });

    it('refuses a worktree that is already there, and one git cannot make', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );
      await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);

      // Act
      const [[, there], [, taken]] = await Promise.all([
        worktrees.create(folder, { slug: 'ada-1', branch: 'office/other' }, undefined),
        worktrees.create(folder, { slug: 'ada-3', branch: 'office/ada-1' }, undefined),
      ]);

      const [, noBase] = await worktrees.create(
        folder,
        { slug: 'ada-4', branch: 'office/ada-4' },
        'no-such-branch',
      );

      // Assert
      expect({ there: there?.message, taken: taken?.message, noBase: noBase?.message }).toEqual({
        noBase: expect.stringMatching(/^git worktree add failed: /),
        there: `A worktree already exists at ${join(parent, 'orders-api.worktrees', 'ada-1')}.`,
        taken: expect.stringMatching(/^git worktree add failed: .*office\/ada-1/),
      });
    });

    it.skipIf(asRoot || process.platform === 'win32')(
      'asks for the folder of worktrees when the account may not make it beside the repository, or write in it',
      async () => {
        // Arrange
        const holder = join(parent, 'holder');
        await mkdir(holder);
        const folder = await repository(holder);
        const worktrees = new LinuxWorktrees(
          new GitCommand(),
          new FileSystemErrors(),
          models.accessRefusalCheck,
          models.folderAccess,
          new OfficeIgnoreFile(new GitCommand()),
        );
        const beside = join(holder, 'orders-api.worktrees');
        await chmod(holder, 0o555);
        const [, cannotMake] = await worktrees.create(
          folder,
          { slug: 'ada-1', branch: 'office/ada-1' },
          undefined,
        );
        await chmod(holder, 0o755);
        await mkdir(beside);
        await chmod(beside, 0o555);

        // Act
        const [, cannotWrite] = await worktrees.create(
          folder,
          { slug: 'ada-1', branch: 'office/ada-1' },
          undefined,
        );

        // Assert
        await chmod(beside, 0o755);
        const fix = `sudo mkdir -p '${beside}' && sudo chown -R "$USER" '${beside}' && sudo chmod -R u+rwX '${beside}'`;
        expect([cannotMake, cannotWrite]).toEqual([
          new FolderAccessFailure(
            holder,
            [{ path: '', at: holder, operation: 'create', code: 'EACCES' }],
            'linux',
            {
              need: 'write',
              fix,
            },
          ),
          new FolderAccessFailure(
            beside,
            [{ path: '', at: beside, operation: 'write', code: 'EACCES' }],
            'linux',
            {
              need: 'write',
              fix,
            },
          ),
        ]);
      },
    );

    it.skipIf(asRoot || process.platform === 'win32')(
      'offers no fix when the folder of worktrees is a link',
      async () => {
        // Arrange
        const folder = await repository(parent);
        const elsewhere = join(parent, 'elsewhere');
        await mkdir(elsewhere);
        await symlink(elsewhere, join(parent, 'orders-api.worktrees'));
        await chmod(elsewhere, 0o555);

        // Act
        const [, failure] = await new GitWorktrees(
          new GitCommand(),
          new FileSystemErrors(),
          models.accessRefusalCheck,
          models.folderAccess,
          new OfficeIgnoreFile(new GitCommand()),
        ).create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);

        // Assert
        await chmod(elsewhere, 0o755);
        expect(failure).toBeInstanceOf(FolderAccessFailure);
        expect(failure).toHaveProperty('need', { need: 'write' });
      },
    );

    it('keeps a worktree that has changes nobody committed', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees(
        new GitCommand(),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      );
      const [worktree] = await worktrees.create(
        folder,
        { slug: 'ada-1', branch: 'office/ada-1' },
        undefined,
      );
      await writeFile(join(worktree!.path, 'new.txt'), 'work in progress');

      // Act
      const [, failure] = await worktrees.remove(worktree!);

      // Assert
      expect({ failure: failure?.message, kept: existsSync(worktree!.path) }).toEqual({
        failure: expect.stringMatching(/^git worktree remove failed:/),
        kept: true,
      });
    });

    it.skipIf(process.platform === 'win32' || asRoot)(
      'keeps a worktree it cannot read, whose changes are not known',
      async () => {
        // Arrange
        const folder = await repository(parent);
        const worktrees = new GitWorktrees(
          new GitCommand(),
          new FileSystemErrors(),
          models.accessRefusalCheck,
          models.folderAccess,
          new OfficeIgnoreFile(new GitCommand()),
        );
        const [worktree] = await worktrees.create(
          folder,
          { slug: 'ada-1', branch: 'office/ada-1' },
          undefined,
        );
        await writeFile(join(worktree!.path, 'new.txt'), 'work in progress');
        await chmod(worktree!.path, 0o000);

        // Act
        const [, failure] = await worktrees.remove(worktree!);
        await chmod(worktree!.path, 0o755);

        // Assert
        expect({
          failed: failure !== undefined,
          kept: existsSync(join(worktree!.path, 'new.txt')),
        }).toEqual({ failed: true, kept: true });
      },
    );

    it('says so when git cannot run', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const [, failure] = await new GitWorktrees(
        new ProgramGit('no-such-git-xp'),
        new FileSystemErrors(),
        models.accessRefusalCheck,
        models.folderAccess,
        new OfficeIgnoreFile(new GitCommand()),
      ).create(folder, { slug: 'x', branch: 'office/x' }, undefined);

      // Assert
      expect(failure?.message).toMatch(/^git is not available:/);
    });
  });
});
