import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { FilesService } from '../../domain/services/files-service/FilesService';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('Finishing on its own (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
    vi.restoreAllMocks();
  });

  /** A git floor on the fake agent with one person; no check rules unless the test adds them. */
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

  async function addCheck(floorId: string, command: string) {
    valueIn(
      await office.run('rules.add', { kind: 'check', title: 'Build', text: command, floorId }),
      created,
    );
  }

  /** Starts a task that finishes on its own and waits until its packet is either left for the user or shipped. */
  async function finishOnItsOwn(floorId: string, staffId: string, prompt = 'hello there') {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'person', staffId },
        finishOnItsOwn: true,
      }),
      started,
    );
    await vi.waitFor(
      () => {
        const now = office.task(task.id);
        expect(now?.status === 'closed' || (now?.status === 'idle' && now.review)).toBeTruthy();
      },
      { timeout: 20_000, interval: 100 },
    );
    // A packet left for the user stays so: give the desk a moment to prove it does not ship it after all.
    await new Promise((resolve) => setTimeout(resolve, 300));
    return task.id;
  }

  const merges = async () => Number(await git(office.project, 'rev-list', '--count', 'main'));
  /** The files `main` holds, by path. */
  const onMain = async () =>
    (await git(office.project, 'ls-tree', '--name-only', 'main')).trim().split('\n');

  describe('happy path', () => {
    it('closes an answer on its own once one check passed, merging nothing and never counting it delivered', async () => {
      // Arrange: the fake agent changes no file, so its packet is an answer.
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId);

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        outcome: task?.outcome,
        merged: (await merges()) - before,
      }).toEqual({ status: 'closed', outcome: undefined, merged: 0 });
    }, 40_000);

    it('closes an answer without counting it delivered', async () => {
      // Arrange: the fake agent changes no file, so its packet is an answer.
      const { floorId, staffId } = await gitFloor();
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'hello there',
          target: { kind: 'person', staffId },
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(() => expect(office.task(task.id)?.review).toBeDefined(), {
        timeout: 20_000,
        interval: 100,
      });

      // Act
      const closed = await office.run('tasks.close', { taskId: task.id });

      // Assert
      expect({
        closed: closed.ok,
        status: office.task(task.id)?.status,
        delivered: office.task(task.id)?.outcome === 'delivered',
      }).toEqual({ closed: true, status: 'closed', delivered: false });
    }, 40_000);
  });

  describe('error handling', () => {
    it('leaves the work in Review and merges nothing on a floor with no checks', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId);

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        inReview: task?.review !== undefined,
        checks: task?.review?.checks,
        outcome: task?.outcome,
        merged: (await merges()) - before,
      }).toEqual({ status: 'idle', inReview: true, checks: [], outcome: undefined, merged: 0 });
    }, 40_000);

    it('leaves the work in Review when its one check fails', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node -e "process.exit(1)"');

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId);

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        outcome: task?.outcome,
        checks: task?.review?.checks.map((check) => check.passed),
      }).toEqual({ status: 'idle', outcome: undefined, checks: [false] });
    }, 40_000);
  });

  describe('work that changed files', () => {
    it('merges committed work on its own once one check passed, and counts it delivered', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(
        floorId,
        staffId,
        'fake: write-file notes.txt and commit',
      );
      // The packet rests in Review for a moment while its merge runs, and the task closes before its outcome is saved:
      // wait for the outcome.
      await vi.waitFor(() => expect(office.task(taskId)?.outcome).toBeDefined(), {
        timeout: 20_000,
        interval: 100,
      });

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        outcome: task?.outcome,
        merged: (await merges()) > before,
        onMain: (await onMain()).includes('notes.txt'),
      }).toEqual({ status: 'closed', outcome: 'delivered', merged: true, onMain: true });
    }, 40_000);

    it('leaves committed work in Review, not as an answer, on a floor with no checks', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(
        floorId,
        staffId,
        'fake: write-file notes.txt and commit',
      );

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        answer: task?.review?.answer,
        uncommitted: task?.review?.uncommitted,
        outcome: task?.outcome,
        merged: (await merges()) - before,
      }).toEqual({
        status: 'idle',
        answer: undefined,
        uncommitted: undefined,
        outcome: undefined,
        merged: 0,
      });
    }, 40_000);
  });

  describe('work nobody committed', () => {
    it('does not finish on its own though its check passed, and the packet lists the file', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId, 'fake: write-file notes.txt');

      // Assert
      const task = office.task(taskId);
      expect({
        status: task?.status,
        checks: task?.review?.checks.map((check) => check.passed),
        answer: task?.review?.answer,
        uncommitted: task?.review?.uncommitted,
        outcome: task?.outcome,
        merged: (await merges()) - before,
      }).toEqual({
        status: 'idle',
        checks: [true],
        answer: undefined,
        uncommitted: { paths: ['notes.txt'], count: 1 },
        outcome: undefined,
        merged: 0,
      });
    }, 40_000);

    it('lists a tracked file the work changed and did not commit', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId, 'fake: write-file README.md');

      // Assert
      const task = office.task(taskId);
      expect({ status: task?.status, uncommitted: task?.review?.uncommitted }).toEqual({
        status: 'idle',
        uncommitted: { paths: ['README.md'], count: 1 },
      });
    }, 40_000);

    it('refuses Merge, leaving main and the packet as they were', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      const taskId = await finishOnItsOwn(floorId, staffId, 'fake: write-file notes.txt');
      const before = await merges();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        ok: shipped.ok,
        failure: shipped.ok ? undefined : shipped.failure,
        status: office.task(taskId)?.status,
        inReview: office.task(taskId)?.review !== undefined,
        merged: (await merges()) - before,
        onMain: (await onMain()).includes('notes.txt'),
      }).toEqual({
        ok: false,
        failure: expect.objectContaining({ name: 'UncommittedWorkFailure', count: 1 }),
        status: 'idle',
        inReview: true,
        merged: 0,
        onMain: false,
      });
    }, 40_000);

    it('lists on the packet a file left in the worktree after the packet was built, when Merge is refused', async () => {
      // Arrange: the packet is built clean; a file then appears in the worktree before the user ships it.
      const { floorId, staffId } = await gitFloor();
      const taskId = await finishOnItsOwn(
        floorId,
        staffId,
        'fake: write-file notes.txt and commit',
      );
      const built = office.task(taskId)?.review?.uncommitted;
      await writeFile(join(office.task(taskId)?.worktree?.path ?? '', 'later.txt'), 'Later.\n');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      expect({
        built,
        ok: shipped.ok,
        status: office.task(taskId)?.status,
        uncommitted: office.task(taskId)?.review?.uncommitted,
      }).toEqual({
        built: undefined,
        ok: false,
        status: 'idle',
        uncommitted: { paths: ['later.txt'], count: 1 },
      });
    }, 40_000);

    it('commits the file and merges it when the user asks to commit and merge', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      const taskId = await finishOnItsOwn(floorId, staffId, 'fake: write-file notes.txt');

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge', commit: true });

      // Assert
      expect({
        ok: shipped.ok,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        onMain: (await onMain()).includes('notes.txt'),
        text: await git(office.project, 'show', 'main:notes.txt'),
      }).toEqual({
        ok: true,
        status: 'closed',
        outcome: 'delivered',
        onMain: true,
        text: 'Written by the fake agent on turn 1.\n',
      });
    }, 40_000);
  });

  describe('a branch that adds nothing to its base', () => {
    it('is delivered as already in main when the user merged its work by hand, with no new merge commit', async () => {
      // Arrange: the work is committed, then the user merges it into main by hand before shipping the packet.
      const { floorId, staffId } = await gitFloor();
      const taskId = await finishOnItsOwn(
        floorId,
        staffId,
        'fake: write-file notes.txt and commit',
      );
      const branch = office.task(taskId)?.worktree?.branch ?? 'no branch';
      await git(office.project, 'merge', '--no-ff', '--no-edit', branch);
      const before = await merges();

      // Act
      const shipped = await office.run('tasks.ship', { taskId, way: 'merge' });

      // Assert
      const { notices } = await office.snapshot();
      expect({
        ok: shipped.ok,
        status: office.task(taskId)?.status,
        outcome: office.task(taskId)?.outcome,
        merged: (await merges()) - before,
        told: notices
          .filter((notice) => notice.kind === 'alreadyMerged')
          .map((notice) => 'into' in notice && notice.into),
      }).toEqual({ ok: true, status: 'closed', outcome: 'delivered', merged: 0, told: ['main'] });
    }, 40_000);
  });

  describe('a file list the office cannot read', () => {
    it('keeps the packet in Review and never treats it as an answer', async () => {
      // Arrange: the work changed nothing, but the office cannot read what it changed.
      const { floorId, staffId } = await gitFloor();
      await addCheck(floorId, 'node --version');
      vi.spyOn(office.get(FilesService), 'taskFiles').mockResolvedValue(
        Ok({ workspaceId: 'unknown', files: [], truncated: false, known: false }),
      );
      const before = await merges();

      // Act
      const taskId = await finishOnItsOwn(floorId, staffId);

      // Assert: not closed as an answer; shipping it found nothing to merge, so it waits for the user.
      const task = office.task(taskId);
      expect({
        status: task?.status,
        answer: task?.review?.answer,
        outcome: task?.outcome,
        merged: (await merges()) - before,
      }).toEqual({ status: 'idle', answer: undefined, outcome: undefined, merged: 0 });
    }, 40_000);
  });

  describe('the folder-tree limit', () => {
    const wipeOff = async () =>
      (await office.snapshot()).rules.find((rule) => rule.id === 'builtin:wipe')?.off ?? false;

    it('is on in a new office, and stays off after a restart where the user switched it off', async () => {
      // Arrange
      await office.start();
      const fresh = await wipeOff();

      // Act
      valueIn(await office.run('rules.update', { ruleId: 'builtin:wipe', off: true }), z.unknown());
      await office.stop();
      await office.start();

      // Assert
      expect({ fresh, afterRestart: await wipeOff() }).toEqual({
        fresh: false,
        afterRestart: true,
      });
    }, 40_000);
  });
});
