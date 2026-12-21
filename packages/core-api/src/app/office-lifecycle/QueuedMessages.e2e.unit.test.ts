import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

describe('Queued messages (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A person whose first turn never ends on its own, so what the user sends to them waits in the queue. */
  async function aTaskInATurn(): Promise<string> {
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
        prompt: 'fake: slow',
        target: { kind: 'person', staffId: person.id },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () =>
        expect(office.tasks().find((t) => t.id === task.id)).toEqual(
          expect.objectContaining({ status: 'working' }),
        ),
      { timeout: 15_000 },
    );
    return task.id;
  }

  function queuedOf(taskId: string): readonly string[] | undefined {
    return office.tasks().find((t) => t.id === taskId)?.queuedMessages;
  }

  it('shows a message sent during a turn as queued, and takes it back when cancelled', async () => {
    // Arrange
    const taskId = await aTaskInATurn();
    await office.run('tasks.send', { taskId, text: 'first', attachments: [] });
    await office.run('tasks.send', { taskId, text: 'second', attachments: [] });
    await vi.waitFor(() => expect(queuedOf(taskId)).toEqual(['first', 'second']));

    // Act
    const result = await office.run('tasks.unqueue', { taskId, index: 0, text: 'first' });

    // Assert
    expect({ ok: result.ok, queued: queuedOf(taskId) }).toEqual({ ok: true, queued: ['second'] });
  }, 60_000);

  it('refuses to cancel a message the queue no longer holds at that place', async () => {
    // Arrange
    const taskId = await aTaskInATurn();
    await office.run('tasks.send', { taskId, text: 'first', attachments: [] });
    await vi.waitFor(() => expect(queuedOf(taskId)).toEqual(['first']));

    // Act
    const stale = await office.run('tasks.unqueue', { taskId, index: 0, text: 'something else' });
    const gone = await office.run('tasks.unqueue', { taskId, index: 3, text: 'first' });

    // Assert
    expect({
      stale: stale.ok ? undefined : stale.failure.name,
      gone: gone.ok ? undefined : gone.failure.name,
      queued: queuedOf(taskId),
    }).toEqual({
      stale: 'MessageAlreadySentFailure',
      gone: 'MessageAlreadySentFailure',
      queued: ['first'],
    });
  }, 60_000);

  it('refuses to cancel a message of a task that does not exist', async () => {
    // Arrange
    await office.start();

    // Act
    const result = await office.run('tasks.unqueue', { taskId: 'nope', index: 0, text: 'x' });

    // Assert
    expect(result.ok ? undefined : result.failure.name).toBe('TaskNotFoundFailure');
  }, 60_000);
});
