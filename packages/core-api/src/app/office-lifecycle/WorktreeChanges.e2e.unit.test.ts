import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { Branches } from '../../domain/ports/Branches';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const taskFiles = z.object({
  files: z.array(z.object({ path: z.string() })),
  known: z.boolean().optional(),
});

/** Taking a folder's permissions away stops nobody running as root, and Windows has no such permissions. */
const permissionsHold = process.platform !== 'win32' && process.getuid?.() !== 0;

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('What a task’s worktree changed, and committing it (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;
  let locked: string[];

  beforeEach(async () => {
    office = await OfficeTesting.create();
    locked = [];
  });

  afterEach(async () => {
    for (const folder of locked) await chmod(folder, 0o755).catch(() => undefined);
    await office.dispose();
    vi.restoreAllMocks();
  });

  /**
   * A git floor on the fake agent with one person and no check rules, so every packet waits for the user. `tracked` are
   * files the repository commits before the office opens it, by path.
   */
  async function gitFloor(tracked: Record<string, string> = {}) {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    for (const [path, text] of Object.entries(tracked)) {
      await mkdir(join(office.project, path, '..'), { recursive: true });
      await writeFile(join(office.project, path), text);
    }
    await git(office.project, 'add', '--force', '.');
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
    await waitForPacket(task.id);
    return task.id;
  }

  /** Waits until the task's turn has ended in a packet in Review, past the turn it was on (`turns`). */
  async function waitForPacket(taskId: string, turns = 0) {
    await vi.waitFor(
      () => {
        const now = office.task(taskId);
        expect(now?.status === 'idle' && now.review !== undefined && (now.turns ?? 0) > turns).toBe(
          true,
        );
      },
      { timeout: 20_000, interval: 100 },
    );
  }

  /** Sends the task a message, with one attachment when `attach`, and waits for its next packet. */
  async function send(taskId: string, text: string, attach = false) {
    const turns = office.task(taskId)?.turns ?? 0;
    valueIn(
      await office.run('tasks.send', {
        taskId,
        text,
        attachments: attach
          ? [
              {
                name: 'notes.txt',
                mediaType: 'text/plain',
                data: Buffer.from('Notes.\n').toString('base64'),
              },
            ]
          : [],
      }),
      z.unknown(),
    );
    await waitForPacket(taskId, turns);
  }

  const worktreeOf = (taskId: string) => office.task(taskId)?.worktree?.path ?? 'no worktree';
  const branchOf = (taskId: string) => office.task(taskId)?.worktree?.branch ?? 'no branch';
  const onBranch = async (branch: string) =>
    (await git(office.project, 'ls-tree', '-r', '--name-only', branch)).trim().split('\n');
  const atMain = (path: string) => git(office.project, 'show', `main:${path}`);
  const snapshotReview = async (taskId: string) =>
    (await office.snapshot()).tasks.find((task) => task.id === taskId)?.review;
  const filesRead = async (taskId: string) =>
    taskFiles.parse(await office.read(`/api/tasks/${taskId}/files`));
  const workKept = async () =>
    (await office.snapshot()).notices
      .filter((notice) => notice.kind === 'workKept')
      .map((notice) => ('taskId' in notice ? notice.taskId : undefined));
  const workKeptWhere = async () =>
    (await office.snapshot()).notices.flatMap((notice) =>
      notice.kind === 'workKept' ? [{ branch: notice.branch, folder: notice.folder }] : [],
    );

  describe('dropping work whose changes could be read', () => {
    it('lets it go without telling the user it was kept', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      const branch = branchOf(taskId);

      // Act
      const dropped = await office.run('tasks.drop', { taskId });

      // Assert
      expect({
        ok: dropped.ok,
        branch: (await git(office.project, 'branch', '--list', branch)).trim(),
        told: await workKept(),
      }).toEqual({ ok: true, branch: '', told: [] });
    }, 40_000);
  });

  describe('dropping clean work whose changes are unknown, the floor’s base branch renamed', () => {
    it('removes the worktree and its branch, and sends no workKept notice', async () => {
      // Arrange: the agent committed its work, then main is renamed, so the task's changes against main cannot be read.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt and commit');
      const branch = branchOf(taskId);
      const worktree = worktreeOf(taskId);
      await git(office.project, 'branch', '-m', 'main', 'trunk');
      const files = await filesRead(taskId);

      // Act
      const dropped = await office.run('tasks.drop', { taskId });

      // Assert
      expect({
        known: files.known,
        ok: dropped.ok,
        outcome: office.task(taskId)?.outcome,
        folder: existsSync(worktree),
        branch: (await git(office.project, 'branch', '--list', branch)).trim(),
        told: await workKept(),
      }).toEqual({
        known: false,
        ok: true,
        outcome: 'dropped',
        folder: false,
        branch: '',
        told: [],
      });
    }, 40_000);
  });

  describe('a files read in Review while a ship runs', () => {
    /** Holds the next read of uncommitted files after git answered, until `release`; resolves once git answered. */
    function holdNextUncommittedRead() {
      const branches = office.get(Branches);
      const real = branches.uncommitted.bind(branches);
      let release = (): void => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let answered = (): void => undefined;
      const gitAnswered = new Promise<void>((resolve) => {
        answered = resolve;
      });
      vi.spyOn(branches, 'uncommitted').mockImplementationOnce(async (folder) => {
        const result = await real(folder);
        answered();
        await released;
        return result;
      });
      return { gitAnswered, release };
    }

    it('keeps the conflict note and the emptied list a Commit and merge saved while the read waited', async () => {
      // Arrange: the first task's shared.txt is on main; the second leaves its own shared.txt uncommitted.
      const { floorId, staffId } = await gitFloor();
      const first = await packet(floorId, staffId, 'fake: write-file shared.txt and commit');
      const second = await packet(floorId, staffId, 'fake: write-file shared.txt');
      await writeFile(join(worktreeOf(second), 'shared.txt'), 'The second task’s text.\n');
      valueIn(await office.run('tasks.ship', { taskId: first, way: 'merge' }), z.unknown());
      const listed = office.task(second)?.review?.uncommitted;
      const hold = holdNextUncommittedRead();
      const read = filesRead(second);
      await hold.gitAnswered;

      // Act
      const shipped = await office.run('tasks.ship', {
        taskId: second,
        way: 'merge',
        commit: true,
      });
      hold.release();
      await read;

      // Assert
      expect({
        listed,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        conflict: office.task(second)?.review?.mergeConflict,
        uncommitted: office.task(second)?.review?.uncommitted,
        shown: (await snapshotReview(second))?.mergeConflict,
        shownUncommitted: (await snapshotReview(second))?.uncommitted,
      }).toEqual({
        listed: { paths: ['shared.txt'], count: 1 },
        ok: false,
        failure: expect.objectContaining({ name: 'MergeConflictFailure', files: ['shared.txt'] }),
        conflict: { into: 'main', files: ['shared.txt'] },
        uncommitted: undefined,
        shown: { into: 'main', files: ['shared.txt'] },
        shownUncommitted: undefined,
      });
    }, 60_000);

    it('writes no note onto a task a Commit and merge delivered while the read waited', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file notes.txt');
      const listed = office.task(taskId)?.review?.uncommitted;
      const hold = holdNextUncommittedRead();
      const read = filesRead(taskId);
      await hold.gitAnswered;

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });
      hold.release();
      await read;

      // Assert
      expect({
        listed,
        ok: shipped.ok,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        review: office.task(taskId)?.review,
        shown: await snapshotReview(taskId),
      }).toEqual({
        listed: { paths: ['notes.txt'], count: 1 },
        ok: true,
        status: 'closed',
        outcome: 'delivered',
        review: undefined,
        shown: undefined,
      });
    }, 40_000);
  });

  /** Untracked scratch in both of the office's scratch folders of the task's worktree. */
  async function scratchIn(taskId: string) {
    await mkdir(join(worktreeOf(taskId), '.cubo', 'scripts'), { recursive: true });
    await writeFile(join(worktreeOf(taskId), '.cubo', 'scripts', 'scratch.mjs'), 'scratch\n');
    await send(taskId, 'here is a file', true);
    await send(taskId, 'fake: write-file notes.txt');
    expect({
      script: existsSync(join(worktreeOf(taskId), '.cubo', 'scripts', 'scratch.mjs')),
      attachment: existsSync(join(worktreeOf(taskId), '.cubo', 'attachments', 'notes.txt')),
    }).toEqual({ script: true, attachment: true });
  }

  describe('files the repository tracks in .cubo', () => {
    it('lists a tracked .cubo/scripts/tool.mjs the agent edited as uncommitted, and Commit and merge puts the change on main', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor({ '.cubo/scripts/tool.mjs': 'v1\n' });
      const taskId = await packet(floorId, staffId, 'fake: write-file .cubo/scripts/tool.mjs');
      const listed = office.task(taskId)?.review?.uncommitted;

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      expect({
        listed,
        ok: shipped.ok,
        outcome: office.task(taskId)?.outcome,
        onMain: await atMain('.cubo/scripts/tool.mjs'),
      }).toEqual({
        listed: { paths: ['.cubo/scripts/tool.mjs'], count: 1 },
        ok: true,
        outcome: 'delivered',
        onMain: 'Written by the fake agent on turn 1.\n',
      });
    }, 40_000);
  });

  describe.each<{ setup: string; tracked: Record<string, string> }>([
    { setup: 'the office’s own .cubo/.gitignore', tracked: {} },
    {
      setup: 'a .cubo/.gitignore of the repository’s that lets scratch through',
      tracked: { '.cubo/.gitignore': '# The project’s own.\ncache/\n' },
    },
  ])('untracked scratch in .cubo/scripts and .cubo/attachments, with $setup', ({ tracked }) => {
    it('is never listed beside the work', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor(tracked);
      const taskId = await packet(floorId, staffId, 'hello there');

      // Act
      await scratchIn(taskId);

      // Assert
      expect({
        record: office.task(taskId)?.review?.uncommitted,
        shown: (await snapshotReview(taskId))?.uncommitted,
      }).toEqual({
        record: { paths: ['notes.txt'], count: 1 },
        shown: { paths: ['notes.txt'], count: 1 },
      });
    }, 40_000);

    it('neither blocks nor is committed by Commit and merge', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor(tracked);
      const taskId = await packet(floorId, staffId, 'hello there');
      await scratchIn(taskId);

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      const files = await onBranch('main');
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        work: files.includes('notes.txt'),
        scratch: files.filter((path) => /^\.cubo\/(scripts|attachments)\//.test(path)),
      }).toEqual({ ok: true, failure: undefined, outcome: 'delivered', work: true, scratch: [] });
    }, 40_000);

    it('neither blocks nor is committed by Commit and keep as branch', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor(tracked);
      const taskId = await packet(floorId, staffId, 'hello there');
      await scratchIn(taskId);
      const branch = branchOf(taskId);

      // Act
      const kept = await office.run('tasks.keep', { taskId, commit: true });

      // Assert
      const files = await onBranch(branch);
      expect({
        ok: kept.ok,
        failure: kept.ok ? undefined : kept.failure,
        outcome: office.task(taskId)?.outcome,
        work: files.includes('notes.txt'),
        scratch: files.filter((path) => /^\.cubo\/(scripts|attachments)\//.test(path)),
      }).toEqual({ ok: true, failure: undefined, outcome: 'kept', work: true, scratch: [] });
    }, 40_000);

    it('neither blocks nor is committed by Commit and open a pull request', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor(tracked);
      const taskId = await packet(floorId, staffId, 'hello there');
      await scratchIn(taskId);
      const branch = branchOf(taskId);

      // Act
      const shipped = await office.run('tasks.ship', {
        taskId,
        way: 'pullRequest',
        commit: true,
      });

      // Assert
      const files = await onBranch(branch);
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        following: office.task(taskId)?.following !== undefined,
        work: files.includes('notes.txt'),
        scratch: files.filter((path) => /^\.cubo\/(scripts|attachments)\//.test(path)),
        kept: existsSync(join(worktreeOf(taskId), '.cubo', 'scripts', 'scratch.mjs')),
      }).toEqual({
        ok: true,
        failure: undefined,
        following: true,
        work: true,
        scratch: [],
        kept: true,
      });
    }, 40_000);
  });

  describe('an old .cubo/.gitignore of only *', () => {
    it('is replaced with the scratch rules when a file is attached, and an app in .cubo/apps there is listed and committed', async () => {
      // Arrange: the task's worktree was made by an earlier version, which wrote `*`.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      const ignore = join(worktreeOf(taskId), '.cubo', '.gitignore');
      await writeFile(ignore, '*\n');

      // Act
      await send(taskId, 'here is a file', true);
      const replaced = await readFile(ignore, 'utf8');
      await send(taskId, 'fake: write-file .cubo/apps/demo/APP.md');
      const listed = office.task(taskId)?.review?.uncommitted;
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      const files = await onBranch('main');
      expect({
        ignore: replaced,
        listed,
        ok: shipped.ok,
        app: files.includes('.cubo/apps/demo/APP.md'),
        scratch: files.filter((path) => path === '.cubo/.gitignore' || /attachments/.test(path)),
      }).toEqual({
        ignore: 'attachments/\nscripts/\n.gitignore\n',
        listed: { paths: ['.cubo/apps/demo/APP.md'], count: 1 },
        ok: true,
        app: true,
        scratch: [],
      });
    }, 40_000);

    it('is replaced when Review reads the files of an old worktree that never had an attachment, and Commit and merge puts its app on main', async () => {
      // Arrange: an earlier version made the worktree with an untracked `*`, and the app built there was hidden by it.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'hello there');
      const worktree = worktreeOf(taskId);
      await writeFile(join(worktree, '.cubo', '.gitignore'), '*\n');
      await mkdir(join(worktree, '.cubo', 'apps', 'demo'), { recursive: true });
      await writeFile(join(worktree, '.cubo', 'apps', 'demo', 'APP.md'), '# Demo\n');
      const hidden = await git(worktree, 'status', '--porcelain', '--untracked-files=all');

      // Act
      const files = await filesRead(taskId);
      const ignore = await readFile(join(worktree, '.cubo', '.gitignore'), 'utf8');
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      const onMain = await onBranch('main');
      expect({
        hidden,
        paths: files.files.map((file) => file.path),
        ignore,
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        app: await atMain('.cubo/apps/demo/APP.md'),
        scratch: onMain.filter((path) => path === '.cubo/.gitignore'),
      }).toEqual({
        hidden: '',
        paths: ['.cubo/apps/demo/APP.md'],
        ignore: 'attachments/\nscripts/\n.gitignore\n',
        ok: true,
        failure: undefined,
        outcome: 'delivered',
        app: '# Demo\n',
        scratch: [],
      });
    }, 40_000);

    it('is left as it is in a new worktree of a repository that tracks it: the repository chose it', async () => {
      // The repository tracks the old file, so it is the repository's choice: the office neither rewrites nor lists it.
      // Arrange
      const { floorId, staffId } = await gitFloor({ '.cubo/.gitignore': '*\n' });

      // Act
      const taskId = await packet(floorId, staffId, 'fake: write-file .cubo/apps/demo/APP.md');
      const ignore = await readFile(join(worktreeOf(taskId), '.cubo', '.gitignore'), 'utf8');

      // Assert
      expect({
        ignore,
        listed: office.task(taskId)?.review?.uncommitted,
        status: await git(worktreeOf(taskId), 'status', '--porcelain', '--untracked-files=all'),
      }).toEqual({ ignore: '*\n', listed: undefined, status: '' });
    }, 40_000);
  });

  describe('a commit git refuses', () => {
    it('refuses to commit over a half-done merge, leaving the index and the merge as they were, as a CommitFailure', async () => {
      // Arrange: main and the task's branch each commit their own shared.txt, and the task's merge of main stopped halfway.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file shared.txt and commit');
      await writeFile(join(office.project, 'shared.txt'), 'Main’s text.\n');
      await git(office.project, 'add', 'shared.txt');
      await git(office.project, 'commit', '-q', '-m', 'Main text');
      await expect(git(worktreeOf(taskId), 'merge', '--no-edit', 'main')).rejects.toThrow();
      const tip = await git(worktreeOf(taskId), 'rev-parse', 'HEAD');
      const cached = await git(worktreeOf(taskId), 'diff', '--cached');
      const stages = await git(worktreeOf(taskId), 'ls-files', '--stage');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        cached: await git(worktreeOf(taskId), 'diff', '--cached'),
        stages: await git(worktreeOf(taskId), 'ls-files', '--stage'),
        tip: await git(worktreeOf(taskId), 'rev-parse', 'HEAD'),
        merging:
          (await git(worktreeOf(taskId), 'rev-parse', '-q', '--verify', 'MERGE_HEAD')) !== '',
        outcome: office.task(taskId)?.outcome,
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({ name: 'CommitFailure', reason: expect.any(String) }),
        cached,
        stages,
        tip,
        merging: true,
        outcome: undefined,
      });
    }, 40_000);

    it('puts back what the agent had staged, and only that, when a hook refuses the commit', async () => {
      // Arrange: the agent staged one file and left another unstaged; the repository's pre-commit hook fails.
      const { floorId, staffId } = await gitFloor();
      const taskId = await packet(floorId, staffId, 'fake: write-file staged.txt');
      await writeFile(join(worktreeOf(taskId), 'unstaged.txt'), 'Not staged.\n');
      await git(worktreeOf(taskId), 'add', 'staged.txt');
      const hook = join(office.project, '.git', 'hooks', 'pre-commit');
      await mkdir(join(hook, '..'), { recursive: true });
      await writeFile(hook, '#!/bin/sh\necho "Lint failed" >&2\nexit 1\n', { mode: 0o755 });
      const tip = await git(worktreeOf(taskId), 'rev-parse', 'HEAD');
      const cached = await git(worktreeOf(taskId), 'diff', '--cached', '--name-status');
      const status = await git(worktreeOf(taskId), 'status', '--porcelain');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        cached: await git(worktreeOf(taskId), 'diff', '--cached', '--name-status'),
        status: await git(worktreeOf(taskId), 'status', '--porcelain'),
        tip: await git(worktreeOf(taskId), 'rev-parse', 'HEAD'),
        outcome: office.task(taskId)?.outcome,
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({
          name: 'CommitFailure',
          reason: expect.stringContaining('Lint failed'),
        }),
        cached,
        status,
        tip,
        outcome: undefined,
      });
      expect({ cached, status }).toEqual({
        cached: 'A\tstaged.txt\n',
        status: 'A  staged.txt\n?? unstaged.txt\n',
      });
    }, 40_000);
  });

  describe.skipIf(!permissionsHold)('a worktree that cannot be read when the turn ends', () => {
    /** A packet whose agent wrote a file and then took every permission off its worktree. */
    async function unreadable() {
      const { floorId, staffId } = await gitFloor();
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'fake: write-file notes.txt and lock',
          target: { kind: 'person', staffId },
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(() => expect(office.task(task.id)?.worktree).toBeDefined(), {
        timeout: 20_000,
        interval: 50,
      });
      locked.push(worktreeOf(task.id));
      await waitForPacket(task.id);
      return task.id;
    }

    it('gives a packet to ship, not an answer, whose changes could not be read', async () => {
      // Arrange
      const taskId = await unreadable();

      // Act
      const files = await filesRead(taskId);

      // Assert
      expect({
        answer: office.task(taskId)?.review?.answer,
        shown: (await snapshotReview(taskId))?.answer,
        status: office.task(taskId)?.status,
        files,
      }).toEqual({
        answer: undefined,
        shown: undefined,
        status: 'idle',
        files: { files: [], known: false },
      });
    }, 40_000);

    it('reads the real files again once the folder can be read', async () => {
      // Arrange
      const taskId = await unreadable();
      const before = await filesRead(taskId);
      await chmod(worktreeOf(taskId), 0o755);

      // Act
      const after = await filesRead(taskId);

      // Assert
      expect({
        before: before.known,
        known: after.known,
        paths: after.files.map((file) => file.path),
      }).toEqual({ before: false, known: undefined, paths: ['notes.txt'] });
    }, 40_000);

    it('lists the uncommitted file on the packet when Review reads the files once the folder can be read', async () => {
      // Arrange
      const taskId = await unreadable();
      const before = office.task(taskId)?.review?.uncommitted;
      await chmod(worktreeOf(taskId), 0o755);

      // Act
      await filesRead(taskId);

      // Assert
      expect({
        before,
        record: office.task(taskId)?.review?.uncommitted,
        shown: (await snapshotReview(taskId))?.uncommitted,
      }).toEqual({
        before: undefined,
        record: { paths: ['notes.txt'], count: 1 },
        shown: { paths: ['notes.txt'], count: 1 },
      });
    }, 40_000);

    it('ships with Commit and merge once Review has read the files again', async () => {
      // Arrange
      const taskId = await unreadable();
      await chmod(worktreeOf(taskId), 0o755);
      await filesRead(taskId);

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        onMain: await atMain('notes.txt'),
      }).toEqual({
        ok: true,
        failure: undefined,
        outcome: 'delivered',
        onMain: 'Written by the fake agent on turn 1.\n',
      });
    }, 40_000);

    it('refuses a plain Merge before Review read the files again with an UncommittedWorkFailure, and lists the file', async () => {
      // Arrange
      const taskId = await unreadable();
      await chmod(worktreeOf(taskId), 0o755);
      const main = await git(office.project, 'rev-parse', 'main');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        outcome: office.task(taskId)?.outcome,
        main: await git(office.project, 'rev-parse', 'main'),
        record: office.task(taskId)?.review?.uncommitted,
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({ name: 'UncommittedWorkFailure', count: 1 }),
        outcome: undefined,
        main,
        record: { paths: ['notes.txt'], count: 1 },
      });
    }, 40_000);

    it('tells the user the work was kept when they drop it, and keeps it on disk', async () => {
      // Arrange
      const taskId = await unreadable();
      const worktree = worktreeOf(taskId);
      const branch = branchOf(taskId);

      // Act
      const dropped = await office.run('tasks.drop', { taskId });
      await chmod(worktree, 0o755);

      // Assert
      expect({
        ok: dropped.ok,
        outcome: office.task(taskId)?.outcome,
        work: await readFile(join(worktree, 'notes.txt'), 'utf8').catch(() => 'gone'),
        branch: (await git(office.project, 'branch', '--list', branch)).trim() !== '',
        told: await workKept(),
        where: await workKeptWhere(),
      }).toEqual({
        ok: true,
        outcome: 'dropped',
        work: 'Written by the fake agent on turn 1.\n',
        branch: true,
        told: [taskId],
        where: [{ branch, folder: worktree }],
      });
    }, 40_000);

    it.each(['tasks.close', 'tasks.drop'])(
      'leaves the worktree and its work on disk after %s',
      async (command) => {
        // Arrange
        const taskId = await unreadable();
        const worktree = worktreeOf(taskId);

        // Act
        const ended = await office.run(command, { taskId });
        await chmod(worktree, 0o755);

        // Assert
        expect({
          ended: ended.ok ? 'ok' : ended.failure,
          work: await readFile(join(worktree, 'notes.txt'), 'utf8').catch(() => 'gone'),
          registered: (await git(office.project, 'worktree', 'list')).includes(worktree),
        }).toEqual({
          ended: 'ok',
          work: 'Written by the fake agent on turn 1.\n',
          registered: true,
        });
      },
      40_000,
    );
  });
});
