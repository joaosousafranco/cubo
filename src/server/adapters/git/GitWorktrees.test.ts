import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeFolderInspector } from '../system/NodeFolderInspector';
import { runGit } from './GitCommand';
import { GitWorktrees } from './GitWorktrees';

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await runGit(folder, args);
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
      const git = await new NodeFolderInspector().repository(folder);

      // Assert
      expect(git).toEqual({ baseBranch: 'trunk' });
    });

    it('knows a repository on no branch', async () => {
      // Arrange
      const folder = await repository(parent);
      await git(folder, 'checkout', '-q', '--detach');

      // Act
      const result = await new NodeFolderInspector().repository(folder);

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
      const results = await Promise.all([inside, plain].map((path) => new NodeFolderInspector().repository(path)));

      // Assert
      expect(results).toEqual([undefined, undefined]);
    });

    it('does not take a folder for a repository when git cannot run', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const result = await new NodeFolderInspector('no-such-git-xp').repository(folder);

      // Assert
      expect(result).toBeUndefined();
    });
  });

  describe('GitWorktrees.tidy', () => {
    it('removes the folder of worktrees once git has forgotten them all', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees();
      const [made] = await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);
      await rm(made!.path, { recursive: true, force: true });

      // Act
      await worktrees.tidy(folder);

      // Assert
      expect(existsSync(`${folder}.worktrees`)).toBe(false);
    });

    it('keeps a worktree that is still there, with its work', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees();
      const [made] = await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);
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
      const worktrees = new GitWorktrees();
      const [worktree] = await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, 'main');
      const created = existsSync(join(worktree!.path, 'README.md'));

      // Act
      const [, failure] = await worktrees.remove(worktree!);

      // Assert
      expect({
        worktree,
        created,
        failure,
        gone: existsSync(worktree!.path),
        branches: (await git(folder, 'branch', '--list', 'office/*')).trim(),
      }).toEqual({
        worktree: { repository: folder, path: join(parent, 'orders-api.worktrees', 'ada-1'), branch: 'office/ada-1' },
        created: true,
        failure: undefined,
        gone: false,
        branches: 'office/ada-1',
      });
    });

    it('starts from the repository’s HEAD without a base branch', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const [worktree] = await new GitWorktrees().create(folder, { slug: 'ada-2', branch: 'office/ada-2' }, undefined);

      // Assert
      expect(existsSync(join(worktree!.path, 'README.md'))).toBe(true);
    });

    it('refuses a worktree that is already there, and one git cannot make', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees();
      await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);

      // Act
      const [[, there], [, taken]] = await Promise.all([
        worktrees.create(folder, { slug: 'ada-1', branch: 'office/other' }, undefined),
        worktrees.create(folder, { slug: 'ada-3', branch: 'office/ada-1' }, undefined),
      ]);

      // Assert
      expect({ there: there?.message, taken: taken?.message }).toEqual({
        there: `A worktree already exists at ${join(parent, 'orders-api.worktrees', 'ada-1')}.`,
        taken: expect.stringMatching(/^git worktree add failed: .*office\/ada-1/),
      });
    });

    it('keeps a worktree that has changes nobody committed', async () => {
      // Arrange
      const folder = await repository(parent);
      const worktrees = new GitWorktrees();
      const [worktree] = await worktrees.create(folder, { slug: 'ada-1', branch: 'office/ada-1' }, undefined);
      await writeFile(join(worktree!.path, 'new.txt'), 'work in progress');

      // Act
      const [, failure] = await worktrees.remove(worktree!);

      // Assert
      expect({ failure: failure?.message, kept: existsSync(worktree!.path) }).toEqual({
        failure: expect.stringMatching(/^git worktree remove failed:/),
        kept: true,
      });
    });

    it('says so when git cannot run', async () => {
      // Arrange
      const folder = await repository(parent);

      // Act
      const [, failure] = await new GitWorktrees('no-such-git-xp').create(
        folder,
        { slug: 'x', branch: 'office/x' },
        undefined,
      );

      // Assert
      expect(failure?.message).toMatch(/^git is not available:/);
    });
  });
});
