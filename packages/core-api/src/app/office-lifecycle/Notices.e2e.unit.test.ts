import type { Notice } from '@cubo/contract/contract/Notices';
import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

/** What the bell's panel shows of a notice: its kind, and for a went-ahead report its action and how many it holds. */
function shown(notice: Notice): readonly unknown[] {
  return notice.kind === 'told'
    ? [notice.id, notice.kind, notice.action, notice.count ?? 1, notice.read]
    : [notice.id, notice.kind, notice.read];
}

describe('Notices (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A floor whose dial tells about every command run, and a person on it given a task that runs one. */
  async function aTaskThatGoesAhead(): Promise<string> {
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const agentType = valueIn(
      await office.run('agentTypes.create', {
        title: 'Runner',
        harnessId: harness.id,
        defaultRunMode: 'manual',
      }),
      created,
    );
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const dial = await office.run('floors.setAutonomy', {
      floorId: floor.id,
      preset: 'custom',
      levels: { ...PRESET_LEVELS.balanced, run: 'tell' },
      planFirst: false,
    });
    expect(dial.ok).toBe(true);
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
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId: floor.id,
        prompt: 'fake: permission',
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await turnsDone(task.id, 1);
    return task.id;
  }

  async function turnsDone(taskId: string, turns: number): Promise<void> {
    await vi.waitFor(
      () =>
        expect(office.tasks().find((t) => t.id === taskId)).toEqual(
          expect.objectContaining({ status: 'idle', turns }),
        ),
      { timeout: 15_000 },
    );
    await office.flushEvents();
  }

  async function goAheadAgain(taskId: string, turns: number): Promise<void> {
    await office.run('tasks.send', { taskId, text: 'fake: permission' });
    await turnsDone(taskId, turns);
  }

  async function toldNotices(): Promise<readonly (readonly unknown[])[]> {
    const { notices } = await office.snapshot();
    return notices.filter((notice) => notice.kind === 'told').map(shown);
  }

  describe('happy path', () => {
    it('keeps one unread went-ahead notice for a task, counting each command it ran alone', async () => {
      // Arrange
      const taskId = await aTaskThatGoesAhead();

      // Act
      await goAheadAgain(taskId, 2);
      await goAheadAgain(taskId, 3);

      // Assert
      expect(await toldNotices()).toEqual([[expect.any(String), 'told', 'Run tests', 3, false]]);
    }, 60_000);

    it('starts a new went-ahead notice once the user read the last one', async () => {
      // Arrange
      const taskId = await aTaskThatGoesAhead();
      await goAheadAgain(taskId, 2);
      const { notices } = await office.snapshot();
      const readId = notices.find((notice) => notice.kind === 'told')?.id ?? 'none';
      await office.run('notices.markRead', { ids: [readId] });

      // Act
      await goAheadAgain(taskId, 3);

      // Assert
      expect(await toldNotices()).toEqual([
        [expect.not.stringMatching(readId), 'told', 'Run tests', 1, false],
        [readId, 'told', 'Run tests', 2, true],
      ]);
    }, 60_000);

    it('posts no notice for giving a task to someone already in the office', async () => {
      // Arrange
      await aTaskThatGoesAhead();

      // Act
      const { notices } = await office.snapshot();

      // Assert: the user's own hire of Ada is told; Ada taking the task is not.
      expect(notices.map((notice) => notice.kind)).toEqual(['told', 'hired']);
    }, 30_000);
  });
});
