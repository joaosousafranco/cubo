import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';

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
  async function finishOnItsOwn(floorId: string, staffId: string) {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt: 'hello there',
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
