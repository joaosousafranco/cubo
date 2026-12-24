import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, type Result } from '@jsfsi-core/ts-crossplatform';

import { TestModels } from '../../../test/TestModels';
import { BaseUncommittedFailure } from '../../domain/models/BaseUncommittedFailure';
import { MergeConflictFailure } from '../../domain/models/MergeConflictFailure';
import { NothingToMergeFailure } from '../../domain/models/NothingToMergeFailure';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { GitCommand } from '../git-command/GitCommand';
import { GitFailure } from '../git-command/GitFailure';
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';
import { GitBranches } from './GitBranches';

async function git(folder: string, ...args: string[]) {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output.trim();
}

async function repository(folder: string) {
  await mkdir(folder, { recursive: true });
  await git(folder, 'init', '-q', '-b', 'main');
  await git(folder, 'config', 'user.email', 'office@example.com');
  await git(folder, 'config', 'user.name', 'Office');
  await git(folder, 'config', 'commit.gpgsign', 'false');
  await writeFile(join(folder, 'README.md'), '# Orders\n');
  await git(folder, 'add', '.');
  await git(folder, 'commit', '-q', '-m', 'First');
}

/** A branch with one commit of its own, left without being checked out. */
async function branchWith(folder: string, branch: string, file: string, text: string) {
  await git(folder, 'checkout', '-q', '-b', branch, 'main');
  await writeFile(join(folder, file), text);
  await git(folder, 'add', '.');
  await git(folder, 'commit', '-q', '-m', branch);
  await git(folder, 'checkout', '-q', 'main');
}

describe('GitBranches', () => {
  let parent: string;
  let folder: string;
  const branches = new GitBranches(
    new GitCommand(),
    new TestModels().files,
    new OfficeIgnoreFile(new GitCommand()),
  );

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-branches-'));
    folder = join(parent, 'orders-api');
    await repository(folder);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(parent, { recursive: true, force: true });
  });

  describe('merge', () => {
    it('merges a branch into the base checked out here, or into the current branch when none is named', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await branchWith(folder, 'office/rui', 'todo.md', 'todo\n');

      // Act
      const [, named] = await branches.merge(folder, 'office/ada', 'main');
      const [, current] = await branches.merge(folder, 'office/rui', undefined);

      // Assert
      expect({ named, current, log: await git(folder, 'log', '--format=%s', '-2') }).toEqual({
        named: undefined,
        current: undefined,
        log: "Merge branch 'office/rui'\nMerge branch 'office/ada'",
      });
    });

    it('merges into a base that is not checked out, leaving the checkout here as it was', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'checkout', '-q', '-b', 'elsewhere');

      // Act
      const [, failure] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect({
        failure,
        here: await git(folder, 'rev-parse', '--abbrev-ref', 'HEAD'),
        merged: await git(folder, 'log', 'main', '--format=%s', '-1'),
        worktrees: (await git(folder, 'worktree', 'list')).split('\n').length,
      }).toEqual({
        failure: undefined,
        here: 'elsewhere',
        merged: "Merge branch 'office/ada'",
        worktrees: 1,
      });
    });

    it('refuses to merge over changes nobody committed, and undoes a merge that conflicts', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'README.md', '# Ada\n');
      await writeFile(join(folder, 'README.md'), '# Mine\n');
      const [, dirty] = await branches.merge(folder, 'office/ada', 'main');
      await git(folder, 'commit', '-q', '-am', 'Mine');

      await branchWith(folder, 'office/rui', 'notes.md', 'notes\n');

      // Act
      const [, conflict] = await branches.merge(folder, 'office/ada', 'main');
      await git(folder, 'checkout', '-q', '-b', 'elsewhere');
      const [, apart] = await branches.merge(folder, 'office/ada', 'main');
      await git(folder, 'checkout', '-q', 'main');
      const [, clean] = await branches.merge(folder, 'office/rui', 'main');

      // Assert: the conflicting files are named, and nothing is left half merged.
      expect({
        dirty,
        named: dirty instanceof BaseUncommittedFailure,
        conflict,
        apart,
        clean,
        status: await git(folder, 'status', '--porcelain'),
      }).toEqual({
        dirty: new BaseUncommittedFailure('main'),
        named: true,
        conflict: new MergeConflictFailure('main', ['README.md']),
        apart: new MergeConflictFailure('main', ['README.md']),
        clean: undefined,
        status: '',
      });
    });

    it('fails outside a repository, and for a base it cannot check out', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');

      // Act
      const [, outside] = await branches.merge(parent, 'office/ada', 'main');
      const [, unknown] = await branches.merge(folder, 'office/ada', 'nope');
      const [, noBranch] = await branches.merge(folder, 'office/gone', 'main');

      // Assert
      expect({
        failures: [outside, unknown].map((failure) => failure instanceof WorkspaceFailure),
        noBranch: noBranch?.message,
      }).toEqual({
        failures: [true, true],
        noBranch: expect.stringMatching(/^git merge --no-ff failed: .*office\/gone/),
      });
    });

    it('fails for a branch that brings nothing the base does not have, here or in a checkout of its own', async () => {
      // Arrange
      await git(folder, 'branch', 'office/idle', 'main');
      const before = await git(folder, 'rev-parse', 'main');
      await git(folder, 'checkout', '-q', '-b', 'elsewhere');

      // Act
      const [, apart] = await branches.merge(folder, 'office/idle', 'main');
      await git(folder, 'checkout', '-q', 'main');
      const [, here] = await branches.merge(folder, 'office/idle', 'main');

      // Assert
      expect({
        apart,
        here,
        named: [apart, here].map((failure) => failure instanceof NothingToMergeFailure),
        message: here?.message,
        moved: (await git(folder, 'rev-parse', 'main')) !== before,
      }).toEqual({
        apart: new NothingToMergeFailure('office/idle', 'main'),
        here: new NothingToMergeFailure('office/idle', 'main'),
        named: [true, true],
        message: 'office/idle brings nothing main does not have yet: there is nothing to merge.',
        moved: false,
      });
    });
  });

  describe('a branch already merged by hand', () => {
    it('is already in the base when its own commits are there, here or in a checkout of its own', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'merge', '-q', '--no-edit', 'office/ada');
      const merged = await git(folder, 'rev-parse', 'main');

      // Act
      const [here] = await branches.merge(folder, 'office/ada', 'main');
      await git(folder, 'checkout', '-q', '-b', 'elsewhere');
      const [apart] = await branches.merge(folder, 'office/ada', 'main');

      // Assert: no new merge commit.
      expect({
        here,
        apart,
        moved: (await git(folder, 'rev-parse', 'main')) !== merged,
      }).toEqual({
        here: { into: 'main', already: true },
        apart: { into: 'main', already: true },
        moved: false,
      });
    });

    it('knows a branch’s own commits from its reflog, and none without one', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'merge', '-q', '--no-edit', 'office/ada');
      await branchWith(folder, 'office/rui', 'rui.md', 'rui\n');
      await git(folder, 'merge', '-q', '--no-edit', 'office/rui');
      await rm(join(folder, '.git', 'logs', 'refs', 'heads', 'office', 'rui'));

      // Act
      const [found] = await branches.merge(folder, 'office/ada', 'main');
      const [, unknown] = await branches.merge(folder, 'office/rui', 'main');

      // Assert: without a reflog, git cannot tell, so it says what it always said.
      expect({ found, unknown: unknown?.message }).toEqual({
        found: { into: 'main', already: true },
        unknown: 'office/rui brings nothing main does not have yet: there is nothing to merge.',
      });
    });

    it('has nothing to merge, not already in, when the branch only moved onto the base: fast-forward, reset or rebase, its own work thrown away', async () => {
      // Arrange: main moves on; three branches with no work of their own follow it, each its own way.
      for (const branch of ['office/ff', 'office/reset', 'office/rebase']) {
        await git(folder, 'branch', branch, 'main');
      }
      await writeFile(join(folder, 'later.md'), 'later\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Later on main');
      await git(folder, 'checkout', '-q', 'office/ff');
      await git(folder, 'merge', '-q', '--ff-only', 'main');
      await git(folder, 'checkout', '-q', 'office/rebase');
      await git(folder, 'rebase', '-q', 'main');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'branch', '-f', 'office/reset', 'main');
      // A fourth made a commit, then threw it away by a reset onto the base.
      await branchWith(folder, 'office/dropped', 'dropped.md', 'dropped\n');
      await git(folder, 'branch', '-f', 'office/dropped', 'main');

      // Act
      const outcomes = [];
      for (const branch of ['office/ff', 'office/reset', 'office/rebase', 'office/dropped']) {
        const [outcome, failure] = await branches.merge(folder, branch, 'main');
        outcomes.push(outcome ?? failure?.message);
      }

      // Assert
      expect(outcomes).toEqual([
        'office/ff brings nothing main does not have yet: there is nothing to merge.',
        'office/reset brings nothing main does not have yet: there is nothing to merge.',
        'office/rebase brings nothing main does not have yet: there is nothing to merge.',
        'office/dropped brings nothing main does not have yet: there is nothing to merge.',
      ]);
    });

    it('is already in when its own commits reached the base rebased, or merged and then followed', async () => {
      // Arrange: one branch's work rebased onto main and fast-forwarded in by hand; another's merged by hand, then the
      // branch fast-forwarded onto main.
      await branchWith(folder, 'office/ada', 'ada.md', 'ada\n');
      await branchWith(folder, 'office/rui', 'rui.md', 'rui\n');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'checkout', '-q', 'office/ada');
      await git(folder, 'rebase', '-q', 'main');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'merge', '-q', '--ff-only', 'office/ada');
      await git(folder, 'merge', '-q', '--no-edit', 'office/rui');
      await git(folder, 'branch', '-f', 'office/rui', 'main');

      // Act
      const [rebased] = await branches.merge(folder, 'office/ada', 'main');
      const [followed] = await branches.merge(folder, 'office/rui', 'main');

      // Assert
      expect({ rebased, followed }).toEqual({
        rebased: { into: 'main', already: true },
        followed: { into: 'main', already: true },
      });
    });

    it('has nothing to merge when the branch only cherry-picked a fix from the base, then rebased onto it', async () => {
      // Arrange: main moves on, then gets fix C; the branch cherry-picks it as C′, then rebases onto main, which drops C′.
      await git(folder, 'branch', 'office/pick', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await writeFile(join(folder, 'fix.md'), 'fix\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Fix C');
      await git(folder, 'checkout', '-q', 'office/pick');
      await git(folder, 'cherry-pick', 'main');
      await git(folder, 'rebase', '-q', 'main');
      await git(folder, 'checkout', '-q', 'main');
      const same =
        (await git(folder, 'rev-parse', 'office/pick')) ===
        (await git(folder, 'rev-parse', 'main'));

      // Act
      const [outcome, failure] = await branches.merge(folder, 'office/pick', 'main');

      // Assert: C′ is a copy of the base's own fix, not work the task delivered.
      expect({ same, outcome, failure: failure?.message }).toEqual({
        same: true,
        outcome: undefined,
        failure: 'office/pick brings nothing main does not have yet: there is nothing to merge.',
      });
    });

    it('is already in when a commit the branch cherry-picked is itself in the base', async () => {
      // Arrange: the branch cherry-picks work from elsewhere as its own commit, and main merges the branch by hand.
      await branchWith(folder, 'office/other', 'other.md', 'other\n');
      await git(folder, 'checkout', '-q', '-b', 'office/pick', 'main');
      await git(folder, 'cherry-pick', 'office/other');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'merge', '-q', '--no-edit', 'office/pick');
      await git(folder, 'branch', '-f', 'office/pick', 'main');

      // Act
      const [outcome] = await branches.merge(folder, 'office/pick', 'main');

      // Assert
      expect(outcome).toEqual({ into: 'main', already: true });
    });

    it('is already in, with no merge commit, when main took every commit of the unchanged branch by cherry-pick', async () => {
      // Arrange: main moves on, then takes the branch's commits as copies, the way "rebase and merge" on a host does.
      await git(folder, 'checkout', '-q', '-b', 'office/ada', 'main');
      for (const name of ['one.md', 'two.md']) {
        await writeFile(join(folder, name), `${name}\n`);
        await git(folder, 'add', '.');
        await git(folder, 'commit', '-q', '-m', name);
      }
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'cherry-pick', 'main..office/ada');
      const tip = await git(folder, 'rev-parse', 'main');

      // Act
      const [outcome] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect({ outcome, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
        outcome: { into: 'main', already: true },
        moved: false,
      });
    });

    describe('on a git that cannot merge trees alone (older than 2.38, merge-tree exits 129)', () => {
      /** A git whose merge-tree, and any other command named, fails the way a given failure says. */
      function gitWhoseMergeTree(failure: WorkspaceFailure, alsoFailing: readonly string[] = []) {
        class OldGit extends GitCommand {
          override async run(
            folder: string,
            args: readonly string[],
          ): Promise<Result<string, WorkspaceFailure>> {
            if (['merge-tree', ...alsoFailing].some((name) => name === args[0]))
              return Fail(failure);
            return super.run(folder, args);
          }
        }
        return new GitBranches(
          new OldGit(),
          new TestModels().files,
          new OfficeIgnoreFile(new GitCommand()),
        );
      }

      it.each([
        [
          'exits 129',
          new GitFailure('git merge-tree --write-tree failed: usage: git merge-tree', 129),
        ],
        ['cannot run', new WorkspaceFailure('git is not available: spawn git ENOENT')],
      ])(
        'is already in, with no merge commit, when main took every commit by cherry-pick and merge-tree %s',
        async (_, failure) => {
          // Arrange
          await git(folder, 'checkout', '-q', '-b', 'office/ada', 'main');
          for (const name of ['one.md', 'two.md']) {
            await writeFile(join(folder, name), `${name}\n`);
            await git(folder, 'add', '.');
            await git(folder, 'commit', '-q', '-m', name);
          }
          await git(folder, 'checkout', '-q', 'main');
          await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
          await git(folder, 'cherry-pick', 'main..office/ada');
          const tip = await git(folder, 'rev-parse', 'main');

          // Act
          const [outcome] = await gitWhoseMergeTree(failure).merge(folder, 'office/ada', 'main');

          // Assert
          expect({ outcome, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
            outcome: { into: 'main', already: true },
            moved: false,
          });
        },
      );

      it('has nothing to merge when the branch undid its own work and main has an unrelated empty commit', async () => {
        // Arrange
        await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
        await git(folder, 'checkout', '-q', 'office/ada');
        await git(folder, 'revert', '--no-edit', 'HEAD');
        await git(folder, 'checkout', '-q', 'main');
        await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on main');
        const tip = await git(folder, 'rev-parse', 'main');

        // Act
        const [, failure] = await gitWhoseMergeTree(
          new GitFailure('git merge-tree --write-tree failed: usage: git merge-tree', 129),
        ).merge(folder, 'office/ada', 'main');

        // Assert
        expect({ failure, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
          failure: new NothingToMergeFailure('office/ada', 'main'),
          moved: false,
        });
      });

      it.each([
        ['git cherry answers', []],
        ['git cherry fails too', ['cherry']],
      ])('merges a branch with work of its own as before when %s', async (_, alsoFailing) => {
        // Arrange
        await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');

        // Act
        const [outcome] = await gitWhoseMergeTree(
          new GitFailure('git merge-tree --write-tree failed: usage: git merge-tree', 129),
          alsoFailing,
        ).merge(folder, 'office/ada', 'main');

        // Assert
        expect(outcome).toEqual({ into: 'main', already: false });
      });
    });

    it('merges as before when main took only some of the branch’s commits by cherry-pick', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada', 'main');
      for (const name of ['one.md', 'two.md']) {
        await writeFile(join(folder, name), `${name}\n`);
        await git(folder, 'add', '.');
        await git(folder, 'commit', '-q', '-m', name);
      }
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'cherry-pick', 'office/ada~1');

      // Act
      const [outcome] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect(outcome).toEqual({ into: 'main', already: false });
    });

    it('merges the branch again when main took its commits by cherry-pick and then reverted them', async () => {
      // Arrange: main takes the branch's commit as a copy, then reverts the copy; git cherry still pairs the two.
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'cherry-pick', 'office/ada');
      await git(folder, 'revert', '--no-edit', 'HEAD');

      // Act
      const [outcome] = await branches.merge(folder, 'office/ada', 'main');

      // Assert: the change is back in main.
      expect({
        outcome,
        log: await git(folder, 'log', '--format=%s', '-1'),
        notes: await readFile(join(folder, 'notes.md'), 'utf8'),
      }).toEqual({
        outcome: { into: 'main', already: false },
        log: "Merge branch 'office/ada'",
        notes: 'notes\n',
      });
    });

    it('is already in, with no merge commit, when main took the branch’s commits squashed into one', async () => {
      // Arrange: the branch makes two commits; main takes them as one, the way "squash and merge" on a host does.
      await git(folder, 'checkout', '-q', '-b', 'office/ada', 'main');
      for (const name of ['one.md', 'two.md']) {
        await writeFile(join(folder, name), `${name}\n`);
        await git(folder, 'add', '.');
        await git(folder, 'commit', '-q', '-m', name);
      }
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await git(folder, 'merge', '-q', '--squash', 'office/ada');
      await git(folder, 'commit', '-q', '-m', 'Squashed');
      const tip = await git(folder, 'rev-parse', 'main');

      // Act
      const [outcome] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect({ outcome, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
        outcome: { into: 'main', already: true },
        moved: false,
      });
    });

    it('has nothing to merge, and makes no merge commit, when the branch’s only commit is a fix it picked from main', async () => {
      // Arrange: main moves on, then gets fix C; the branch cherry-picks it as C′ and stays as it is.
      await git(folder, 'branch', 'office/pick', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Later on main');
      await writeFile(join(folder, 'fix.md'), 'fix\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Fix C');
      await git(folder, 'checkout', '-q', 'office/pick');
      await git(folder, 'cherry-pick', 'main');
      await git(folder, 'checkout', '-q', 'main');
      const tip = await git(folder, 'rev-parse', 'main');

      // Act
      const [, failure] = await branches.merge(folder, 'office/pick', 'main');

      // Assert
      expect({ failure, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
        failure: new NothingToMergeFailure('office/pick', 'main'),
        moved: false,
      });
    });

    it('has nothing to merge, not already in, when the branch undid its own work and main has an unrelated empty commit', async () => {
      // Arrange: the branch commits a change and reverts it; its squash is empty, like main's empty commit.
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'checkout', '-q', 'office/ada');
      await git(folder, 'revert', '--no-edit', 'HEAD');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on main');
      const tip = await git(folder, 'rev-parse', 'main');

      // Act
      const [, failure] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect({ failure, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
        failure: new NothingToMergeFailure('office/ada', 'main'),
        moved: false,
      });
    });

    it('has nothing to merge, not already in, when the branch’s only commit is empty and main has an empty commit too', async () => {
      // Arrange
      await git(folder, 'checkout', '-q', '-b', 'office/ada', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on the branch');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on main');
      const tip = await git(folder, 'rev-parse', 'main');

      // Act
      const [, failure] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect({ failure, moved: (await git(folder, 'rev-parse', 'main')) !== tip }).toEqual({
        failure: new NothingToMergeFailure('office/ada', 'main'),
        moved: false,
      });
    });

    it('takes a branch for one that changes something when git cannot compare its trees', async () => {
      // Arrange
      class NoTrees extends GitCommand {
        override async run(
          folder: string,
          args: readonly string[],
        ): Promise<Result<string, WorkspaceFailure>> {
          if (args.length === 3 && args.every((arg, at) => at === 0 || arg.endsWith('^{tree}')))
            return Fail(new WorkspaceFailure('git rev-parse failed'));
          return super.run(folder, args);
        }
      }
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'merge', '-q', '--squash', 'office/ada');
      await git(folder, 'commit', '-q', '-m', 'Squashed');

      // Act
      const [outcome] = await new GitBranches(
        new NoTrees(),
        new TestModels().files,
        new OfficeIgnoreFile(new GitCommand()),
      ).merge(folder, 'office/ada', 'main');

      // Assert
      expect(outcome).toEqual({ into: 'main', already: true });
    });

    it('says nothing to merge when git cannot read the branch’s reflog', async () => {
      // Arrange
      class NoReflog extends GitCommand {
        override async run(
          folder: string,
          args: readonly string[],
        ): Promise<Result<string, WorkspaceFailure>> {
          if (args[0] === 'reflog') return Fail(new WorkspaceFailure('git reflog failed'));
          return super.run(folder, args);
        }
      }
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'merge', '-q', '--no-edit', 'office/ada');

      // Act
      const [, failure] = await new GitBranches(
        new NoReflog(),
        new TestModels().files,
        new OfficeIgnoreFile(new GitCommand()),
      ).merge(folder, 'office/ada', 'main');

      // Assert
      expect(failure?.message).toBe(
        'office/ada brings nothing main does not have yet: there is nothing to merge.',
      );
    });

    it('merges a branch with work of its own as before, saying so', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');

      // Act
      const [outcome] = await branches.merge(folder, 'office/ada', 'main');

      // Assert
      expect(outcome).toEqual({ into: 'main', already: false });
    });
  });

  describe('uncommitted and commitAll', () => {
    it('lists the files nobody committed, untracked ones included, and commits them all with a message', async () => {
      // Arrange
      await writeFile(join(folder, 'README.md'), '# Changed\n');
      await mkdir(join(folder, 'src'));
      await writeFile(join(folder, 'src', 'new.ts'), 'export {};\n');

      // Act
      const [listed] = await branches.uncommitted(folder);
      const [, committed] = await branches.commitAll(folder, 'Uncommitted work from Fix it');
      const [after] = await branches.uncommitted(folder);

      // Assert
      expect({
        listed,
        committed,
        after,
        log: await git(folder, 'log', '--format=%s', '-1'),
      }).toEqual({
        listed: ['README.md', 'src/new.ts'],
        committed: undefined,
        after: [],
        log: 'Uncommitted work from Fix it',
      });
    });

    it('leaves the office’s scratch in .cubo out of what it lists and commits, and keeps apps and tracked files in', async () => {
      // Arrange: an agent's script and an attachment, an app it wrote, and a skill the repository keeps under .cubo.
      await mkdir(join(folder, '.cubo', 'skills'), { recursive: true });
      await writeFile(join(folder, '.cubo', 'skills', 'review.md'), 'v1\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Skill');
      await writeFile(join(folder, '.cubo', 'skills', 'review.md'), 'v2\n');
      for (const [where, name] of [
        ['scripts', 'count.sh'],
        ['attachments', 'notes.txt'],
        ['apps/board', 'APP.md'],
      ] as const) {
        await mkdir(join(folder, '.cubo', where), { recursive: true });
        await writeFile(join(folder, '.cubo', where, name), 'text\n');
      }
      await writeFile(join(folder, 'notes.md'), 'notes\n');

      // Act
      const [listed] = await branches.uncommitted(folder);
      const [, committed] = await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        listed: [...(listed ?? [])].sort(),
        committed,
        inCommit: (await git(folder, 'show', '--name-only', '--format=', 'HEAD'))
          .split('\n')
          .sort(),
        untracked: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({
        listed: ['.cubo/apps/board/APP.md', '.cubo/skills/review.md', 'notes.md'],
        committed: undefined,
        inCommit: ['.cubo/apps/board/APP.md', '.cubo/skills/review.md', 'notes.md'],
        untracked: '?? .cubo/attachments/notes.txt\n?? .cubo/scripts/count.sh',
      });
    });

    it('never takes a skill an agent staged for proposal into the user’s branch', async () => {
      // Arrange
      await mkdir(join(folder, '.cubo', 'proposals', 'skills', 'post'), { recursive: true });
      await writeFile(join(folder, '.cubo', 'proposals', 'skills', 'post', 'SKILL.md'), 'staged\n');

      // Act
      const [listed] = await branches.uncommitted(folder);
      await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        listed,
        left: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ listed: [], left: '?? .cubo/proposals/skills/post/SKILL.md' });
    });

    it('lists and commits the files the repository tracks in .cubo/scripts and .cubo/attachments, not the scratch beside them', async () => {
      // Arrange: a script and a picture the repository keeps there, then one changed and one deleted, beside new scratch.
      for (const where of ['scripts', 'attachments']) {
        await mkdir(join(folder, '.cubo', where), { recursive: true });
      }
      await writeFile(join(folder, '.cubo', 'scripts', 'release.sh'), 'v1\n');
      await writeFile(join(folder, '.cubo', 'attachments', 'logo.svg'), '<svg/>\n');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-q', '-m', 'Kept under .cubo');
      await writeFile(join(folder, '.cubo', 'scripts', 'release.sh'), 'v2\n');
      await rm(join(folder, '.cubo', 'attachments', 'logo.svg'));
      await writeFile(join(folder, '.cubo', 'scripts', 'count.sh'), 'scratch\n');
      await writeFile(join(folder, '.cubo', 'attachments', 'notes.txt'), 'scratch\n');

      // Act
      const [listed] = await branches.uncommitted(folder);
      const [, committed] = await branches.commitAll(folder, 'Uncommitted work from Fix it');
      const [after] = await branches.uncommitted(folder);

      // Assert
      expect({
        listed: [...(listed ?? [])].sort(),
        committed,
        inCommit: (await git(folder, 'show', '--name-status', '--format=', 'HEAD')).trim(),
        after,
        left: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({
        listed: ['.cubo/attachments/logo.svg', '.cubo/scripts/release.sh'],
        committed: undefined,
        inCommit: 'D\t.cubo/attachments/logo.svg\nM\t.cubo/scripts/release.sh',
        after: [],
        left: '?? .cubo/attachments/notes.txt\n?? .cubo/scripts/count.sh',
      });
    });

    it('commits in a worktree whose .cubo ignore file hides scratch in both .cubo/scripts and .cubo/attachments', async () => {
      // Arrange: the ignore file a worktree gets, and scratch it hides; git refuses to add an ignored path named to it.
      for (const where of ['scripts', 'attachments']) {
        await mkdir(join(folder, '.cubo', where), { recursive: true });
      }
      await writeFile(
        join(folder, '.cubo', '.gitignore'),
        'attachments/\nscripts/\nproposals/\n.gitignore\n',
      );
      await writeFile(join(folder, '.cubo', 'scripts', 'count.sh'), 'scratch\n');
      await writeFile(join(folder, '.cubo', 'attachments', 'notes.txt'), 'scratch\n');
      await writeFile(join(folder, 'notes.md'), 'notes\n');

      // Act
      const [listed] = await branches.uncommitted(folder);
      const [, committed] = await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        listed,
        committed,
        inCommit: await git(folder, 'show', '--name-only', '--format=', 'HEAD'),
        left: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({
        listed: ['notes.md'],
        committed: undefined,
        inCommit: 'notes.md',
        left: '',
      });
    });

    it('replaces an old ignore file of only * before it lists or commits, so the apps it hid go in', async () => {
      // Arrange: a worktree from before, whose untracked `.cubo/.gitignore` of `*` hides an app; it never got an attachment.
      await mkdir(join(folder, '.cubo', 'apps', 'board'), { recursive: true });
      await writeFile(join(folder, '.cubo', 'apps', 'board', 'APP.md'), 'app\n');
      const listing = join(parent, 'listing');
      await git(parent, 'clone', '-q', folder, listing);
      await mkdir(join(listing, '.cubo', 'apps', 'board'), { recursive: true });
      await writeFile(join(listing, '.cubo', 'apps', 'board', 'APP.md'), 'app\n');
      for (const checkout of [folder, listing]) {
        await writeFile(join(checkout, '.cubo', '.gitignore'), '*\n');
      }

      // Act
      const [listed] = await branches.uncommitted(listing);
      const [, committed] = await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        listed,
        committed,
        inCommit: await git(folder, 'show', '--name-only', '--format=', 'HEAD'),
      }).toEqual({
        listed: ['.cubo/apps/board/APP.md'],
        committed: undefined,
        inCommit: '.cubo/apps/board/APP.md',
      });
    });

    it('leaves the index as it was when the commit fails', async () => {
      // Arrange: a file the agent staged itself, one it did not, and a hook that refuses every commit.
      await writeFile(join(folder, 'staged.md'), 'staged\n');
      await git(folder, 'add', 'staged.md');
      await writeFile(join(folder, 'loose.md'), 'loose\n');
      await writeFile(join(folder, 'README.md'), '# Changed\n');
      await writeFile(join(folder, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', {
        mode: 0o755,
      });

      // Act
      const [, failure] = await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        failed: failure instanceof WorkspaceFailure,
        staged: await git(folder, 'diff', '--cached', '--name-only'),
        status: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({
        failed: true,
        staged: 'staged.md',
        status: 'M README.md\nA  staged.md\n?? loose.md',
      });
    });

    it('takes back many scratch files without a command line longer than Windows allows', async () => {
      // Arrange: more scratch than fits on one command line there, behind a git that records every command it runs.
      class Recording extends GitCommand {
        readonly longest: number[] = [];
        override run(
          folder: string,
          args: readonly string[],
        ): Promise<Result<string, WorkspaceFailure>> {
          this.longest.push(args.join(' ').length);
          return super.run(folder, args);
        }
        override runWithInput(
          folder: string,
          args: readonly string[],
          input: string,
        ): Promise<Result<string, WorkspaceFailure>> {
          this.longest.push(args.join(' ').length);
          return super.runWithInput(folder, args, input);
        }
      }
      const recording = new Recording();
      await mkdir(join(folder, '.cubo', 'scripts'), { recursive: true });
      const names = Array.from({ length: 800 }, (_, n) => `scratch-file-with-a-long-name-${n}.sh`);
      for (const name of names) await writeFile(join(folder, '.cubo', 'scripts', name), 'x\n');
      await writeFile(join(folder, 'notes.md'), 'notes\n');

      // Act
      const [, committed] = await new GitBranches(
        recording,
        new TestModels().files,
        new OfficeIgnoreFile(new GitCommand()),
      ).commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        committed,
        longest: Math.max(...recording.longest) < 8_000,
        inCommit: await git(folder, 'show', '--name-only', '--format=', 'HEAD'),
        left: (await git(folder, 'status', '--porcelain', '--untracked-files=all')).split('\n')
          .length,
      }).toEqual({ committed: undefined, longest: true, inCommit: 'notes.md', left: names.length });
    });

    it.each(['add', 'reset'])(
      'stops, leaving the index as it was, when git refuses to %s',
      async (refused) => {
        // Arrange: a staged file, scratch to take back out, and a git that refuses one step.
        class Refusing extends GitCommand {
          override run(
            folder: string,
            args: readonly string[],
          ): Promise<Result<string, WorkspaceFailure>> {
            if (args[0] === refused) return Promise.resolve(Fail(new WorkspaceFailure('refused')));
            return super.run(folder, args);
          }
          override runWithInput(
            folder: string,
            args: readonly string[],
            input: string,
          ): Promise<Result<string, WorkspaceFailure>> {
            if (args[0] === refused) return Promise.resolve(Fail(new WorkspaceFailure('refused')));
            return super.runWithInput(folder, args, input);
          }
        }
        await writeFile(join(folder, 'staged.md'), 'staged\n');
        await git(folder, 'add', 'staged.md');
        await mkdir(join(folder, '.cubo', 'scripts'), { recursive: true });
        await writeFile(join(folder, '.cubo', 'scripts', 'count.sh'), 'scratch\n');
        await writeFile(join(folder, 'loose.md'), 'loose\n');

        // Act
        const [, failure] = await new GitBranches(
          new Refusing(),
          new TestModels().files,
          new OfficeIgnoreFile(new GitCommand()),
        ).commitAll(folder, 'Uncommitted work from Fix it');

        // Assert
        expect({
          failure: failure?.message,
          staged: await git(folder, 'diff', '--cached', '--name-only'),
          log: await git(folder, 'log', '--format=%s', '-1'),
        }).toEqual({ failure: 'refused', staged: 'staged.md', log: 'First' });
      },
    );

    it('keeps intent-to-add and skip-worktree entries in the index when the commit fails', async () => {
      // Arrange: a file only intended to be added, one git is told to skip, and a hook that refuses every commit.
      await writeFile(join(folder, 'later.md'), 'later\n');
      await git(folder, 'add', '--intent-to-add', 'later.md');
      await git(folder, 'update-index', '--skip-worktree', 'README.md');
      await writeFile(join(folder, 'loose.md'), 'loose\n');
      await writeFile(join(folder, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', {
        mode: 0o755,
      });
      const before = await git(folder, 'ls-files', '--stage', '-t');

      // Act
      const [, failure] = await branches.commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        failed: failure instanceof WorkspaceFailure,
        entries: await git(folder, 'ls-files', '--stage', '-t'),
        status: await git(folder, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ failed: true, entries: before, status: 'A later.md\n?? loose.md' });
    });

    it('leaves nothing staged when the commit fails in a repository that had no index yet', async () => {
      // Arrange: a repository with no commit, whose index is gone by the time it is saved, and a hook that refuses.
      class NoIndexYet extends GitCommand {
        override async run(
          folder: string,
          args: readonly string[],
        ): Promise<Result<string, WorkspaceFailure>> {
          const result = await super.run(folder, args);
          if (args.includes('--git-path')) await rm(join(folder, '.git', 'index'), { force: true });
          return result;
        }
      }
      const empty = join(parent, 'empty');
      await mkdir(empty);
      await git(empty, 'init', '-q', '-b', 'main');
      await writeFile(join(empty, 'notes.md'), 'notes\n');
      await writeFile(join(empty, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', {
        mode: 0o755,
      });

      // Act
      const [, failure] = await new GitBranches(
        new NoIndexYet(),
        new TestModels().files,
        new OfficeIgnoreFile(new GitCommand()),
      ).commitAll(empty, 'First work');

      // Assert
      expect({
        failed: failure instanceof WorkspaceFailure,
        staged: await git(empty, 'ls-files'),
        status: await git(empty, 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ failed: true, staged: '', status: '?? notes.md' });
    });

    it('commits nothing when git cannot say where the index is', async () => {
      // Arrange
      class NoIndexPath extends GitCommand {
        override run(
          folder: string,
          args: readonly string[],
        ): Promise<Result<string, WorkspaceFailure>> {
          if (args.includes('--git-path'))
            return Promise.resolve(Fail(new WorkspaceFailure('no path')));
          return super.run(folder, args);
        }
      }
      await writeFile(join(folder, 'notes.md'), 'notes\n');

      // Act
      const [, failure] = await new GitBranches(
        new NoIndexPath(),
        new TestModels().files,
        new OfficeIgnoreFile(new GitCommand()),
      ).commitAll(folder, 'Uncommitted work from Fix it');

      // Assert
      expect({
        failure: failure?.message,
        log: await git(folder, 'log', '--format=%s', '-1'),
      }).toEqual({
        failure: 'no path',
        log: 'First',
      });
    });

    it('commits as the office when nobody set who commits, and as the user when they did', async () => {
      // Arrange: no identity anywhere, and git may not make one up from the machine.
      vi.stubEnv('GIT_CONFIG_GLOBAL', join(parent, 'no-global-config'));
      vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
      await git(folder, 'config', '--unset', 'user.email');
      await git(folder, 'config', '--unset', 'user.name');
      await git(folder, 'config', 'user.useConfigOnly', 'true');
      await writeFile(join(folder, 'notes.md'), 'notes\n');
      const [, anonymous] = await branches.commitAll(folder, 'As the office');
      const office = await git(folder, 'log', '--format=%an <%ae>', '-1');
      await git(folder, 'config', 'user.name', 'Ada');
      await writeFile(join(folder, 'todo.md'), 'todo\n');

      // Act
      const [, named] = await branches.commitAll(folder, 'Half as the user');

      // Assert
      expect({
        anonymous,
        office,
        named,
        half: await git(folder, 'log', '--format=%an <%ae>', '-1'),
      }).toEqual({
        anonymous: undefined,
        office: 'Cubo <office@localhost>',
        named: undefined,
        half: 'Ada <office@localhost>',
      });
    });

    it.skipIf(process.platform === 'win32')(
      'passes on what a hook that refuses the commit says, leaving the files uncommitted',
      async () => {
        // Arrange
        const hook = join(folder, '.git', 'hooks', 'pre-commit');
        await writeFile(hook, '#!/bin/sh\necho "Lint failed: notes.md" >&2\nexit 1\n', {
          mode: 0o755,
        });
        await writeFile(join(folder, 'notes.md'), 'notes\n');

        // Act
        const [, refused] = await branches.commitAll(folder, 'Refused');

        // Assert
        expect({
          refused: refused?.message,
          log: await git(folder, 'log', '--format=%s', '-1'),
          left: (await branches.uncommitted(folder))[0],
        }).toEqual({
          refused: expect.stringContaining('Lint failed: notes.md'),
          log: 'First',
          left: ['notes.md'],
        });
      },
    );

    it('fails outside a repository, and when there is nothing to commit', async () => {
      // Act
      const [, outside] = await branches.uncommitted(parent);
      const [, commitOutside] = await branches.commitAll(parent, 'Outside');
      const [, nothing] = await branches.commitAll(folder, 'Nothing');

      // Assert
      expect(
        [outside, commitOutside, nothing].map((failure) => failure instanceof WorkspaceFailure),
      ).toEqual([true, true, true]);
    });

    it('refuses to commit over a merge left half done, touching nothing', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'README.md', '# Ada\n');
      await writeFile(join(folder, 'README.md'), '# Mine\n');
      await git(folder, 'commit', '-q', '-am', 'Mine');
      await new GitCommand().run(folder, ['merge', '--no-edit', 'office/ada']);
      const before = await git(folder, 'status', '--porcelain');

      // Act
      const [, failure] = await branches.commitAll(folder, 'Over a conflict');

      // Assert
      expect({
        failed: failure instanceof WorkspaceFailure,
        status: await git(folder, 'status', '--porcelain'),
        log: await git(folder, 'log', '--format=%s', '-1'),
      }).toEqual({ failed: true, status: before, log: 'Mine' });
    });
  });

  describe('merged', () => {
    it('knows a branch reached its base here or where the base is pushed to', async () => {
      // Arrange
      const remote = join(parent, 'remote.git');
      await git(parent, 'init', '-q', '--bare', '-b', 'main', remote);
      await git(folder, 'remote', 'add', 'origin', remote);
      await git(folder, 'push', '-q', '-u', 'origin', 'main');
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await branchWith(folder, 'office/rui', 'todo.md', 'todo\n');
      await branchWith(folder, 'office/eva', 'eva.md', 'eva\n');
      await git(folder, 'merge', '-q', '--no-edit', 'office/ada');
      const other = join(parent, 'other');
      await git(parent, 'clone', '-q', remote, other);
      await git(other, 'config', 'user.email', 'office@example.com');
      await git(other, 'config', 'user.name', 'Office');
      await git(other, 'config', 'commit.gpgsign', 'false');
      await git(other, 'fetch', '-q', folder, 'office/rui');
      await git(other, 'merge', '-q', '--no-edit', 'FETCH_HEAD');
      await git(other, 'push', '-q', 'origin', 'main');

      // Act
      const found = [
        await branches.merged(folder, 'office/ada', 'main'),
        await branches.merged(folder, 'office/rui', 'main'),
        await branches.merged(folder, 'office/eva', 'main'),
        await branches.merged(folder, 'office/ada', undefined),
      ];

      // Assert
      expect(found).toEqual([true, true, false, true]);
    });

    it('does not take a branch that changes nothing for one squashed into a base with an empty commit', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
      await git(folder, 'checkout', '-q', 'office/ada');
      await git(folder, 'revert', '--no-edit', 'HEAD');
      await git(folder, 'checkout', '-q', '-b', 'office/rui', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on the branch');
      await git(folder, 'checkout', '-q', 'main');
      await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Empty on main');

      // Act
      const found = [
        await branches.merged(folder, 'office/ada', 'main'),
        await branches.merged(folder, 'office/rui', 'main'),
      ];

      // Assert
      expect(found).toEqual([false, false]);
    });
  });

  it('knows a branch squashed or rebased into its base, and one with changes still its own', async () => {
    // Arrange
    await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');
    await branchWith(folder, 'office/rui', 'todo.md', 'todo\n');
    await branchWith(folder, 'office/eva', 'eva.md', 'eva\n');
    await git(folder, 'merge', '-q', '--squash', 'office/ada');
    await git(folder, 'commit', '-q', '-m', 'Ada, squashed');
    await git(folder, 'cherry-pick', 'office/rui');
    await git(folder, 'checkout', '-q', '--orphan', 'alone');
    await git(folder, 'commit', '-q', '-m', 'Alone');
    await git(folder, 'checkout', '-q', 'main');

    // Act
    const found = await Promise.all(
      ['office/ada', 'office/rui', 'office/eva', 'alone'].map((branch) =>
        branches.merged(folder, branch, 'main'),
      ),
    );

    // Assert
    expect(found).toEqual([true, true, false, false]);
  });

  it('knows a branch reached its base in a repository that pushes nowhere', async () => {
    // Arrange
    await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');

    // Act
    const before = await branches.merged(folder, 'office/ada', 'main');
    await git(folder, 'merge', '-q', '--no-edit', 'office/ada');
    const after = await branches.merged(folder, 'office/ada', 'main');

    // Assert
    expect({ before, after }).toEqual({ before: false, after: true });
  });

  describe('remove', () => {
    it('deletes a branch, merged or not, and fails for one that is not there', async () => {
      // Arrange
      await branchWith(folder, 'office/ada', 'notes.md', 'notes\n');

      // Act
      const [, removed] = await branches.remove(folder, 'office/ada');
      const [, missing] = await branches.remove(folder, 'office/ada');

      // Assert
      expect({
        removed,
        missing: missing instanceof WorkspaceFailure,
        left: await git(folder, 'branch', '--list', 'office/*'),
      }).toEqual({ removed: undefined, missing: true, left: '' });
    });
  });
});
