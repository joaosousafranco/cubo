import { z } from 'zod';

import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

const WAIT = { timeout: 4_500, interval: 10 };

describe('Command limits on a harness terminal (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  describe('error handling', () => {
    it('starts nothing a limit forbids, and says so to the agent and in the task', async () => {
      // Arrange
      await office.start({ listen: true });
      const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
      const type = valueIn(
        await office.run('agentTypes.create', {
          title: 'Echo',
          harnessId: harness.id,
          defaultRunMode: 'yolo',
        }),
        created,
      );
      await office.run('settings.update', { officeHarnessId: harness.id });
      valueIn(
        await office.run('rules.add', {
          kind: 'limit',
          limitOn: 'command',
          title: 'No forbidden script',
          text: 'npm run forbidden',
        }),
        created,
      );
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const { departments } = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const ada = valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: departments[0].id,
          agentTypeId: type.id,
          name: 'Ada',
        }),
        created,
      );

      // Act
      const { task } = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'fake: term forbidden',
          target: { kind: 'person', staffId: ada.id },
          finishOnItsOwn: false,
        }),
        started,
      );
      await vi.waitFor(
        async () => expect(JSON.stringify(await office.transcript(task.id))).toContain('refused:'),
        WAIT,
      );
      const transcript = await office.transcript(task.id);
      const { terminals } = await office.snapshot();

      // Assert
      expect({ transcript, terminals }).toEqual({
        transcript: expect.arrayContaining([
          expect.objectContaining({
            kind: 'permission',
            title: 'npm run forbidden',
            outcome: 'auto-denied',
            rule: 'No forbidden script',
          }),
          expect.objectContaining({
            text: 'refused: The office refused this, not the user: the limit “No forbidden script” stops it. Do not try to get around it.',
          }),
        ]),
        terminals: [],
      });
    });
  });
});
