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

  /** A person of a type in the given run mode, on a floor where one script is forbidden. */
  async function hire(defaultRunMode: 'manual' | 'yolo') {
    await office.start({ listen: true });
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    const type = valueIn(
      await office.run('agentTypes.create', {
        title: 'Echo',
        harnessId: harness.id,
        defaultRunMode,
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
    return async (prompt: string) =>
      valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt,
          target: { kind: 'person', staffId: ada.id },
          finishOnItsOwn: false,
        }),
        started,
      ).task.id;
  }

  const taskOf = async (taskId: string) =>
    (await office.snapshot()).tasks.find((task) => task.id === taskId)!;
  const cardOf = (taskId: string) =>
    vi.waitFor(async () => {
      const { pendingPermission } = await taskOf(taskId);
      expect(pendingPermission).toBeDefined();
      return pendingPermission!;
    }, WAIT);
  const idle = (taskId: string) =>
    vi.waitFor(async () => expect((await taskOf(taskId)).status).toBe('idle'), WAIT);

  describe('error handling', () => {
    it.each(['yolo', 'manual'] as const)(
      'starts nothing a limit forbids in %s mode, without asking, and says so to the agent and in the task',
      async (mode) => {
        // Arrange
        const give = await hire(mode);

        // Act
        const taskId = await give('fake: term forbidden');
        await vi.waitFor(
          async () => expect(JSON.stringify(await office.transcript(taskId))).toContain('refused:'),
          WAIT,
        );
        const transcript = await office.transcript(taskId);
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
      },
    );
  });

  describe('the environment sent with a command', () => {
    it('starts nothing when a value holds text a limit stops, naming the variable and not the value', async () => {
      // Arrange
      const give = await hire('manual');
      valueIn(
        await office.run('rules.add', {
          kind: 'limit',
          limitOn: 'command',
          title: 'No value one',
          text: '1',
        }),
        created,
      );

      // Act
      const taskId = await give('fake: term build');
      await idle(taskId);

      // Assert
      expect({
        transcript: await office.transcript(taskId),
        terminals: (await office.snapshot()).terminals,
      }).toEqual({
        transcript: expect.arrayContaining([
          expect.objectContaining({ outcome: 'auto-denied', rule: 'No value one (CI)' }),
          expect.objectContaining({
            text: 'refused: The office refused this, not the user: the limit “No value one” stops the value of the environment variable CI. Do not try to get around it.',
          }),
        ]),
        terminals: [],
      });
    });
  });

  describe('in a mode that asks before running commands', () => {
    it('starts a command once the card is allowed, showing of its environment the names alone', async () => {
      // Arrange
      const give = await hire('manual');
      const taskId = await give('fake: term build');
      const card = await cardOf(taskId);
      const before = (await office.snapshot()).terminals;

      // Act
      await office.run('tasks.answer', { taskId, cardId: card.id, optionId: card.options[0]!.id });
      await idle(taskId);

      // Assert
      expect({
        card: { title: card.title, detail: JSON.parse(card.detail!) },
        before,
        after: (await office.snapshot()).terminals.map((tab) => tab.openedBy.kind),
      }).toEqual({
        card: {
          title: 'npm run build',
          detail: {
            command: 'npm',
            args: ['run', 'build'],
            cwd: expect.any(String),
            environment: ['CI'],
          },
        },
        before: [],
        after: ['agent'],
      });
    });

    it('asks again for a command just allowed when the harness adds a variable its card never showed', async () => {
      // Arrange
      const give = await hire('manual');
      const taskId = await give('fake: ask-term build');
      const card = await cardOf(taskId);

      // Act
      await office.run('tasks.answer', { taskId, cardId: card.id, optionId: 'allow' });
      const again = await vi.waitFor(async () => {
        const next = (await taskOf(taskId)).pendingPermission;
        expect(next).toBeDefined();
        expect(next!.id).not.toBe(card.id);
        return next!;
      }, WAIT);
      await office.run('tasks.stop', { taskId });
      await vi.waitFor(async () => expect((await taskOf(taskId)).status).toBe('stopped'), WAIT);

      // Assert
      expect({
        title: again.title,
        variables: JSON.parse(again.detail!).environment,
        always: again.always,
      }).toEqual({ title: 'npm run build', variables: ['CI'] });
    });

    it('asks again in a later turn for a command allowed in an earlier one', async () => {
      // Arrange
      const give = await hire('manual');
      const taskId = await give('fake: ask-run build');
      const first = await cardOf(taskId);
      await office.run('tasks.answer', { taskId, cardId: first.id, optionId: 'allow' });
      await idle(taskId);

      // Act
      await office.run('tasks.send', { taskId, text: 'fake: term build', attachments: [] });
      const card = await cardOf(taskId);
      await office.run('tasks.stop', { taskId });
      await vi.waitFor(async () => expect((await taskOf(taskId)).status).toBe('stopped'), WAIT);

      // Assert
      expect({ title: card.title, terminals: (await office.snapshot()).terminals }).toEqual({
        title: 'npm run build',
        terminals: [],
      });
    });
  });
});
