import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('Shipping a task’s branch (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
    vi.restoreAllMocks();
  });

  /** A git floor on the fake agent with one person and no check rules, so every packet waits for the user. */
  async function gitFloor() {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    await git(office.project, 'add', '.');
    await git(office.project, 'commit', '-q', '-m', 'First');
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Echo',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: agentType.id,
        name: 'Ada',
      }),
      created,
    );
    return { floorId: floor.id, staffId: person.id };
  }

  /** Starts a task and waits until its packet is in Review. */
  async function packet(floorId: string, staffId: string, prompt: string) {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () => {
        const now = office.task(task.id);
        expect(now?.status === 'idle' && now.review !== undefined).toBe(true);
      },
      { timeout: 20_000, interval: 100 },
    );
    return task.id;
  }

  const worktreeOf = (taskId: string) => office.task(taskId)?.worktree?.path ?? 'no worktree';
  const branchOf = (taskId: string) => office.task(taskId)?.worktree?.branch ?? 'no branch';
  const mainTip = () => git(office.project, 'rev-parse', 'main').then((sha) => sha.trim());
  const commitsOnMain = async () =>
    Number(await git(office.project, 'rev-list', '--count', 'main'));
  const onMain = async () =>
    (await git(office.project, 'ls-tree', '-r', '--name-only', 'main')).trim().split('\n');
  const alreadyMerged = async () =>
    (await office.snapshot()).notices
      .filter((notice) => notice.kind === 'alreadyMerged')
      .map((notice) => ('into' in notice ? notice.into : undefined));
  const snapshotReview = async (taskId: string) =>
    (await office.snapshot()).tasks.find((task) => task.id === taskId)?.review;

  describe('the office’s .cubo folder', () => {
    it('gives a new task’s worktree a .cubo/.gitignore that keeps out attachments, scripts and itself', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();

      // Act
      const taskId = await packet(floorId, staffId, 'hello there');

      // Assert
      expect(await readFile(join(worktreeOf(taskId), '.cubo', '.gitignore'), 'utf8')).toBe(
        'attachments/\nscripts/\n.gitignore\n',
      );
    }, 40_000);

    it('neither lists nor commits a file the agent wrote in .cubo/scripts, so the packet ships as an answer', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();

      // Act
      const taskId = await packet(floorId, staffId, 'fake: write-file .cubo/scripts/x.mjs');

      // Assert
      const review = office.task(taskId)?.review;
      expect({
        written: existsSync(join(worktreeOf(taskId), '.cubo/scripts/x.mjs')),
        uncommitted: review?.uncommitted,
        answer: review?.answer,
        status: await git(worktreeOf(taskId), 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ written: true, uncommitted: undefined, answer: true, status: '' });
    }, 40_000);

    it('closes on its own a task whose only file is in .cubo/scripts, merging nothing', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      valueIn(
        await office.run('rules.add', {
          kind: 'check',
          title: 'Build',
          text: 'node --version',
          floorId,
        }),
        created,
      );
      const before = await commitsOnMain();
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'fake: write-file .cubo/scripts/x.mjs',
          target: { kind: 'person', staffId },
          finishOnItsOwn: true,
        }),
        started,
      );

      // Act
      await vi.waitFor(() => expect(office.task(task.id)?.status).toBe('closed'), {
        timeout: 20_000,
        interval: 100,
      });

      // Assert
      expect({
        merged: (await commitsOnMain()) - before,
        onMain: (await onMain()).some((path) => path.startsWith('.cubo/')),
      }).toEqual({ merged: 0, onMain: false });
    }, 40_000);

    it('lists a file in .cubo/apps as uncommitted, and Commit and merge puts it on main', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file .cubo/apps/demo/APP.md');
      const listed = office.task(taskId)?.review?.uncommitted;

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      const files = await onMain();
      expect({
        listed,
        ok: shipped.ok,
        outcome: office.task(taskId)?.outcome,
        app: files.includes('.cubo/apps/demo/APP.md'),
        scratch: files.filter(
          (path) => path === '.cubo/.gitignore' || path.startsWith('.cubo/scripts'),
        ),
      }).toEqual({
        listed: { paths: ['.cubo/apps/demo/APP.md'], count: 1 },
        ok: true,
        outcome: 'delivered',
        app: true,
        scratch: [],
      });
    }, 40_000);

    it('keeps .cubo/.gitignore as it was when a file is attached to the task', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      const ignore = join(worktreeOf(taskId), '.cubo', '.gitignore');
      const before = await readFile(ignore, 'utf8');

      // Act
      valueIn(
        await office.run('tasks.send', {
          taskId,
          text: 'here is a file',
          attachments: [
            {
              name: 'notes.txt',
              mediaType: 'text/plain',
              data: Buffer.from('Notes.\n').toString('base64'),
            },
          ],
        }),
        z.unknown(),
      );
      await vi.waitFor(
        () =>
          expect(existsSync(join(worktreeOf(taskId), '.cubo/attachments/notes.txt'))).toBe(true),
        { timeout: 20_000, interval: 100 },
      );

      // Assert
      expect({
        before,
        after: await readFile(ignore, 'utf8'),
        attachmentsIgnore: await readFile(
          join(worktreeOf(taskId), '.cubo/attachments/.gitignore'),
          'utf8',
        ),
        status: await git(worktreeOf(taskId), 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({
        before: 'attachments/\nscripts/\n.gitignore\n',
        after: 'attachments/\nscripts/\n.gitignore\n',
        attachmentsIgnore: '*\n',
        status: '',
      });
    }, 40_000);
  });

  describe('a branch already in main', () => {
    it('is delivered as already in main, with no new merge commit and the notice', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      await git(office.project, 'merge', '--no-ff', '--no-edit', branchOf(taskId));
      const before = await commitsOnMain();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        newCommits: (await commitsOnMain()) - before,
        told: await alreadyMerged(),
      }).toEqual({
        ok: true,
        status: 'closed',
        outcome: 'delivered',
        newCommits: 0,
        told: ['main'],
      });
    }, 40_000);

    it('still has nothing to merge for a branch with no commits, and is not delivered', async () => {
      // Arrange: the agent changed nothing, so its branch sits on main's tip with no commit of its own.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        told: await alreadyMerged(),
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({
          name: 'NothingToMergeFailure',
          into: 'main',
          message: expect.stringContaining('nothing to merge'),
        }),
        outcome: undefined,
        main: before,
        told: [],
      });
    }, 40_000);

    /** Main moves on with a commit of its own, made by hand in the project. */
    async function mainMovesOn() {
      await writeFile(join(office.project, 'other.txt'), 'Someone else’s work.\n');
      await git(office.project, 'add', 'other.txt');
      await git(office.project, 'commit', '-q', '-m', 'Other work');
    }

    it.each([
      ['fast-forwarded', ['merge', '--ff-only', 'main']],
      ['reset', ['reset', '-q', '--hard', 'main']],
    ])(
      'has nothing to merge for a branch with no commit of its own %s onto a main that moved on, and is not delivered',
      async (_, moveOnto) => {
        // Arrange
        const { floorId, staffId } = await gitFloor();
        const taskId = await packet(floorId, staffId, 'hello there');
        await mainMovesOn();
        await git(worktreeOf(taskId), ...moveOnto);
        const before = await mainTip();

        // Act
        const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

        // Assert
        expect({
          moved: (await git(worktreeOf(taskId), 'rev-parse', 'HEAD')).trim(),
          ok: shipped.ok,
          failure: shipped.ok ? undefined : shipped.failure,
          outcome: office.task(taskId)?.outcome,
          main: await mainTip(),
          told: await alreadyMerged(),
        }).toEqual({
          moved: before,
          ok: false,
          failure: expect.objectContaining({
            name: 'NothingToMergeFailure',
            into: 'main',
            message: expect.stringContaining('nothing to merge'),
          }),
          outcome: undefined,
          main: before,
          told: [],
        });
      },
      40_000,
    );

    it('is delivered as already in main for a branch with its own commit that main fast-forwarded to by hand', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      await git(office.project, 'merge', '--ff-only', branchOf(taskId));
      const before = await commitsOnMain();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        outcome: office.task(taskId)?.outcome,
        newCommits: (await commitsOnMain()) - before,
        told: await alreadyMerged(),
      }).toEqual({ ok: true, outcome: 'delivered', newCommits: 0, told: ['main'] });
    }, 40_000);

    it('is delivered as already in main for a branch with its own commit, rebased onto a main that moved on and then merged by hand', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      const own = (await git(worktreeOf(taskId), 'rev-parse', 'HEAD')).trim();
      await mainMovesOn();
      await git(worktreeOf(taskId), 'rebase', '-q', 'main');
      await git(office.project, 'merge', '--ff-only', branchOf(taskId));
      const rewritten = (await git(worktreeOf(taskId), 'rev-parse', 'HEAD')).trim() !== own;
      const before = await commitsOnMain();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        rewritten,
        ok: shipped.ok,
        outcome: office.task(taskId)?.outcome,
        newCommits: (await commitsOnMain()) - before,
        told: await alreadyMerged(),
      }).toEqual({
        rewritten: true,
        ok: true,
        outcome: 'delivered',
        newCommits: 0,
        told: ['main'],
      });
    }, 40_000);
  });

  describe('a main that took copies of the branch’s commits', () => {
    /** Sends the task a message and waits for its next packet. */
    async function send(taskId: string, text: string) {
      const turns = office.task(taskId)?.turns ?? 0;
      valueIn(await office.run('tasks.send', { taskId, text, attachments: [] }), z.unknown());
      await vi.waitFor(
        () => {
          const now = office.task(taskId);
          expect(
            now?.status === 'idle' && now.review !== undefined && (now.turns ?? 0) > turns,
          ).toBe(true);
        },
        { timeout: 20_000, interval: 100 },
      );
    }

    /** A packet whose branch has two commits of its own, `notes.txt` then `more.txt`, with main moved on since. */
    async function twoCommits() {
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      await send(taskId, 'fake: write-file more.txt and commit');
      const commits = (
        await git(office.project, 'rev-list', '--reverse', `main..${branchOf(taskId)}`)
      )
        .trim()
        .split('\n');
      await writeFile(join(office.project, 'other.txt'), 'Someone else’s work.\n');
      await git(office.project, 'add', 'other.txt');
      await git(office.project, 'commit', '-q', '-m', 'Other work');
      return { taskId, commits };
    }

    /**
     * Main moves on, then gets a fix: the fix's parent is not the branch's tip, so a pick of it on the branch is a copy, never
     * the very same commit (which it would be, made in the same second on the same parent).
     */
    async function mainGetsAFix() {
      for (const [path, message] of [
        ['other.txt', 'Other work'],
        ['fix.txt', 'Fix'],
      ] as const) {
        await writeFile(join(office.project, path), `${message}.\n`);
        await git(office.project, 'add', path);
        await git(office.project, 'commit', '-q', '-m', message);
      }
    }

    it('is delivered as already in main, with the notice and no new commit, when main cherry-picked every commit and the branch stayed as it was', async () => {
      // Arrange
      const { taskId, commits } = await twoCommits();
      await git(office.project, 'cherry-pick', ...commits);
      const tip = (await git(office.project, 'rev-parse', branchOf(taskId))).trim();
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        commits: commits.length,
        branch: (await git(office.project, 'rev-parse', branchOf(taskId))).trim(),
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        told: await alreadyMerged(),
      }).toEqual({
        commits: 2,
        branch: tip,
        ok: true,
        failure: undefined,
        outcome: 'delivered',
        main: before,
        told: ['main'],
      });
    }, 60_000);

    it('merges as usual when main cherry-picked only some of the commits', async () => {
      // Arrange
      const { taskId, commits } = await twoCommits();
      await git(office.project, 'cherry-pick', commits[0]!);
      const tip = (await git(office.project, 'rev-parse', branchOf(taskId))).trim();
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      const parents = (await git(office.project, 'rev-list', '--parents', '-n', '1', 'main'))
        .trim()
        .split(' ')
        .slice(1);
      const files = await onMain();
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        parents,
        files: ['notes.txt', 'more.txt'].filter((path) => files.includes(path)),
        told: await alreadyMerged(),
      }).toEqual({
        ok: true,
        failure: undefined,
        outcome: 'delivered',
        parents: [before, tip],
        files: ['notes.txt', 'more.txt'],
        told: [],
      });
    }, 60_000);

    it('merges for real, with no already-in notice, when main cherry-picked the branch’s commit and then reverted it', async () => {
      // Arrange: main moves on, so its pick is a copy with a parent of its own; then main reverts the copy.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      const own = (await git(office.project, 'rev-list', `main..${branchOf(taskId)}`))
        .trim()
        .split('\n');
      await writeFile(join(office.project, 'other.txt'), 'Someone else’s work.\n');
      await git(office.project, 'add', 'other.txt');
      await git(office.project, 'commit', '-q', '-m', 'Other work');
      await git(office.project, 'cherry-pick', own[0]!);
      await git(office.project, 'revert', '--no-edit', 'HEAD');
      const reverted = !(await onMain()).includes('notes.txt');
      const tip = (await git(office.project, 'rev-parse', branchOf(taskId))).trim();
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      const parents = (await git(office.project, 'rev-list', '--parents', '-n', '1', 'main'))
        .trim()
        .split(' ')
        .slice(1);
      expect({
        own: own.length,
        reverted,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        parents,
        notes: await git(office.project, 'show', 'main:notes.txt'),
        told: await alreadyMerged(),
      }).toEqual({
        own: 1,
        reverted: true,
        ok: true,
        failure: undefined,
        outcome: 'delivered',
        parents: [before, tip],
        notes: 'Written by the fake agent on turn 1.\n',
        told: [],
      });
    }, 60_000);

    it('is delivered as already in main, with the notice and no new commit, when main squash-merged the branch’s two commits by hand', async () => {
      // Arrange
      const { taskId, commits } = await twoCommits();
      await git(office.project, 'merge', '--squash', branchOf(taskId));
      await git(office.project, 'commit', '-q', '-m', 'Squashed');
      const before = await mainTip();
      const count = await commitsOnMain();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      const files = await onMain();
      expect({
        commits: commits.length,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        newCommits: (await commitsOnMain()) - count,
        files: ['notes.txt', 'more.txt'].filter((path) => files.includes(path)),
        told: await alreadyMerged(),
      }).toEqual({
        commits: 2,
        ok: true,
        failure: undefined,
        status: 'closed',
        outcome: 'delivered',
        main: before,
        newCommits: 0,
        files: ['notes.txt', 'more.txt'],
        told: ['main'],
      });
    }, 60_000);

    it('has nothing to merge when the branch’s only commit is a fix it cherry-picked from main, and is not delivered', async () => {
      // Arrange: main gets a fix after the task started, and the task's branch picks it, a copy with a parent of its own.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      await mainGetsAFix();
      await git(worktreeOf(taskId), 'cherry-pick', 'main');
      const own = Number(
        await git(office.project, 'rev-list', '--count', `main..${branchOf(taskId)}`),
      );
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        own,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        told: await alreadyMerged(),
      }).toEqual({
        own: 1,
        ok: false,
        failure: expect.objectContaining({ name: 'NothingToMergeFailure', into: 'main' }),
        outcome: undefined,
        main: before,
        told: [],
      });
    }, 40_000);

    it('has nothing to merge, and is not delivered, when the agent cherry-picked main’s fix and then rebased onto main', async () => {
      // Arrange: the agent picks main's fix, then rebases, which drops the copy as main has it.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      await mainGetsAFix();
      await git(worktreeOf(taskId), 'cherry-pick', 'main');
      const picked = (await git(worktreeOf(taskId), 'rev-parse', 'HEAD')).trim();
      await git(worktreeOf(taskId), 'rebase', '-q', 'main');
      const rebased = (await git(worktreeOf(taskId), 'rev-parse', 'HEAD')).trim();
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        picked: picked !== before,
        rebased,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        told: await alreadyMerged(),
      }).toEqual({
        picked: true,
        rebased: before,
        ok: false,
        failure: expect.objectContaining({ name: 'NothingToMergeFailure', into: 'main' }),
        status: 'idle',
        outcome: undefined,
        main: before,
        told: [],
      });
    }, 40_000);
  });

  describe('a main whose checkout has changes nobody committed', () => {
    it('refuses the merge with a BaseUncommittedFailure, leaving main and its changes as they were', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      await writeFile(join(office.project, 'README.md'), '# Orders, being edited\n');
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        main: await mainTip(),
        status: await git(office.project, 'status', '--porcelain'),
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({
          name: 'BaseUncommittedFailure',
          into: 'main',
          message: 'main has changes nobody committed; commit them first.',
        }),
        outcome: undefined,
        main: before,
        status: ' M README.md\n',
      });
    }, 40_000);
  });

  describe('a merge that conflicts', () => {
    /**
     * Two tasks that each commit their own `shared.txt`; the first is merged, so the second conflicts with main. The second
     * task's text is its own, committed in its worktree: the fake agent writes the same text on the same turn, and two
     * agents committing it in the same second would make the very same commit, which merges cleanly.
     */
    async function conflicting() {
      const { floorId, staffId } = await gitFloor();
      const first = await packet(floorId, staffId, 'fake: write-file shared.txt and commit');
      const second = await packet(floorId, staffId, 'fake: write-file shared.txt');
      await writeFile(join(worktreeOf(second), 'shared.txt'), 'The second task’s text.\n');
      await git(worktreeOf(second), 'add', 'shared.txt');
      await git(worktreeOf(second), 'commit', '-q', '-m', 'Second text');
      valueIn(await office.run('tasks.ship', { taskId: first, way: 'merge' }), z.unknown());
      return { floorId, staffId, first, second };
    }

    it('fails with a MergeConflictFailure that names the file, leaving main as it was and no merge in progress', async () => {
      // Arrange
      const { second } = await conflicting();
      const before = await mainTip();

      // Act
      const shipped = await office.run('tasks.ship', { taskId: second, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        main: await mainTip(),
        status: await git(office.project, 'status', '--porcelain'),
        mergeHead: existsSync(join(office.project, '.git', 'MERGE_HEAD')),
        task: office.task(second)?.status,
        conflict: office.task(second)?.review?.mergeConflict,
        shown: (await snapshotReview(second))?.mergeConflict,
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({
          name: 'MergeConflictFailure',
          into: 'main',
          files: ['shared.txt'],
        }),
        main: before,
        status: '',
        mergeHead: false,
        task: 'idle',
        conflict: { into: 'main', files: ['shared.txt'] },
        shown: { into: 'main', files: ['shared.txt'] },
      });
    }, 60_000);

    it('keeps the conflict on the packet across a restart', async () => {
      // Arrange
      const { second } = await conflicting();
      await office.run('tasks.ship', { taskId: second, way: 'merge' });
      await office.get(TaskJournal).flush();

      // Act
      await office.stop();
      await office.start();

      // Assert
      expect({
        conflict: office.task(second)?.review?.mergeConflict,
        shown: (await snapshotReview(second))?.mergeConflict,
      }).toEqual({
        conflict: { into: 'main', files: ['shared.txt'] },
        shown: { into: 'main', files: ['shared.txt'] },
      });
    }, 60_000);

    it('sends the task the message to resolve, and its next packet no longer has the conflict', async () => {
      // Arrange: the message is the one "Send back to resolve" sends.
      const { second } = await conflicting();
      await office.run('tasks.ship', { taskId: second, way: 'merge' });
      const message = [
        `[Review] Merging ${branchOf(second)} into main conflicts in:`,
        '- shared.txt',
        'Merge main into your branch, resolve the conflicts, commit the result, and tell me when it is done.',
      ].join('\n');
      const repliesBefore = (await office.transcript(second)).filter(
        (entry) => entry.kind === 'agent',
      ).length;

      // Act
      const sent = await office.run('tasks.send', {
        taskId: second,
        text: message,
        attachments: [],
      });
      await vi.waitFor(
        async () => {
          const replies = (await office.transcript(second)).filter(
            (entry) => entry.kind === 'agent',
          );
          expect(replies.length).toBeGreaterThan(repliesBefore);
          const now = office.task(second);
          expect(now?.status === 'idle' && now.review !== undefined).toBe(true);
        },
        { timeout: 20_000, interval: 100 },
      );

      // Assert
      const transcript = await office.transcript(second);
      expect({
        sent: sent.ok,
        received: transcript.some(
          (entry) => entry.kind === 'user' && 'text' in entry && entry.text.includes(message),
        ),
        conflict: office.task(second)?.review?.mergeConflict,
        shown: (await snapshotReview(second))?.mergeConflict,
      }).toEqual({ sent: true, received: true, conflict: undefined, shown: undefined });
    }, 60_000);
  });

  describe('commit, then a merge that fails', () => {
    it('lists no uncommitted files on the packet once they were committed, in the record and the snapshot', async () => {
      // Arrange: the first task's shared.txt is on main; the second leaves its own shared.txt uncommitted.
      const { floorId, staffId } = await gitFloor();
      const first = await packet(floorId, staffId, 'fake: write-file shared.txt and commit');
      const second = await packet(floorId, staffId, 'fake: write-file shared.txt');
      await writeFile(join(worktreeOf(second), 'shared.txt'), 'The second task’s text.\n');
      valueIn(await office.run('tasks.ship', { taskId: first, way: 'merge' }), z.unknown());
      const listed = office.task(second)?.review?.uncommitted;

      // Act
      const shipped = await office.run('tasks.ship', {
        taskId: second,
        way: 'merge',
        commit: true,
      });

      // Assert
      expect({
        listed,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        committed: await git(worktreeOf(second), 'status', '--porcelain', '--untracked-files=all'),
        record: office.task(second)?.review?.uncommitted,
        shown: (await snapshotReview(second))?.uncommitted,
      }).toEqual({
        listed: { paths: ['shared.txt'], count: 1 },
        ok: false,
        failure: expect.objectContaining({ name: 'MergeConflictFailure', files: ['shared.txt'] }),
        committed: '',
        record: undefined,
        shown: undefined,
      });
    }, 60_000);
  });
});
