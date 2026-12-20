import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import {
  answerOracle,
  flush,
  type TestOfficeOptions,
  testOffice,
} from '../../../../test/TestOffice';
import { SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { FloorHasLeadFailure } from '../../models/FloorHasLeadFailure';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { QUIET_MS } from '../../models/LeadWatch';
import { NotALeadTaskFailure } from '../../models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../models/NotFloorDirectorFailure';
import type { SpecCapability } from '../../models/SpecCapability';
import type { SpecChange } from '../../models/SpecChange';
import { StorageFailure } from '../../models/StorageFailure';
import { DESK_TITLE, type Task } from '../../models/Task';
import type { TaskCard } from '../../models/TaskCard';
import { FloorLead } from '../floor-lead/FloorLead';
import { FloorDirector } from './FloorDirector';

const models = new TestModels();

const RITA = aStaffMember();
const DORA = aStaffMember({ id: 'staff-9', name: 'Dora', agentTypeId: 'unit-director' });
const ago = (ms: number) => new Date(Date.parse(TEST_NOW) - ms).toISOString();

const FAILED = aTask({
  id: 'lead-1',
  title: 'Fix the bug',
  status: 'failed',
  updatedAt: ago(1000),
  failure: { reason: 'turn', message: 'The agent stopped answering.' },
});
const DESK = aTask({
  id: 'desk',
  staffId: 'staff-9',
  agentTypeId: 'unit-director',
  status: 'idle',
  title: 'Desk',
  desk: true,
});

function office(
  tasks: readonly Task[],
  director: string | null = 'staff-9',
  more: TestOfficeOptions = {},
) {
  const built = testOffice({
    ...more,
    floors: [aFloor(director ? { lead: { staffId: director, since: TEST_NOW } } : {})],
    staff: [RITA, DORA],
    agentTypes: [
      anAgentType(),
      anAgentType({ id: 'unit-director', title: 'Unit Director' }),
      anAgentType({ id: 'floor-director', title: 'Floor Director', hidden: true }),
    ],
  });
  for (const task of tasks) built.journal.save(task);
  const send = vi.spyOn(built.tasksService, 'send').mockResolvedValue(Ok(undefined));
  const restart = vi.spyOn(built.tasksService, 'restart').mockResolvedValue(Ok(undefined));
  return { ...built, send, restart };
}

/** The open desks of the floor, by person and first message. */
const desks = (built: ReturnType<typeof office>) =>
  built.journal
    .all()
    .filter((task) => task.desk && task.status !== 'closed')
    .map(({ id, staffId, prompt }) => ({ id, staffId, prompt }));

const CHECKOUT: SpecCapability = {
  id: 'cap-1',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [
    {
      id: 'req-1',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
    },
    {
      id: 'req-2',
      title: 'Receipts',
      statement: 'A paid order sends a receipt.',
      scenarios: [{ id: 'scn-7', when: 'an order is paid', then: 'a receipt is sent' }],
    },
  ],
  kept: true,
  source: { kind: 'you' },
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
};

const helped = (built: ReturnType<typeof office>) =>
  built.lead
    .list()
    .filter((entry) => entry.kind === 'helped')
    .map(({ taskId, text }) => `${taskId} ${text}`);

describe('FloorDirector', () => {
  describe('the watch', () => {
    it('tells the director at their desk once about each blocked lead, and again when it is blocked anew', async () => {
      // Arrange
      const built = office([
        FAILED,
        { ...DESK, id: 'old-desk', createdAt: ago(5000) },
        DESK,
        aTask({ id: 'quiet', status: 'working', updatedAt: ago(QUIET_MS) }),
      ]);

      // Act
      await built.director.watch();
      await built.director.watch();
      built.journal.save({ ...FAILED, updatedAt: ago(10) });
      await built.director.watch();

      // Assert
      expect({ sent: built.send.mock.calls, helped: helped(built) }).toEqual({
        sent: [
          [
            'desk',
            `[Office] Rita's task "Fix the bug" (lead-1) looks blocked: the task failed (The agent stopped answering.). ` +
              'Look with floor_tasks, help with floor_message or leads_restart, or ask the user.',
          ],
          [
            'desk',
            `[Office] Rita's task "Fix the bug" (quiet) looks blocked: it has been working without a word for 15 minutes. ` +
              'Look with floor_tasks, help with floor_message or leads_restart, or ask the user.',
          ],
          ['desk', expect.stringContaining('(lead-1) looks blocked: the task failed')],
        ],
        helped: [
          `lead-1 failed ${ago(10)}`,
          `quiet quiet ${ago(QUIET_MS)}`,
          `lead-1 failed ${ago(1000)}`,
        ],
      });
    });

    it('does not tell the director again about a blocked lead after the office restarts', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      await built.director.watch();
      const restartedLead = new FloorLead(
        built.floors,
        built.staff,
        built.agentTypes,
        built.rules,
        built.leadRecords,
        built.oracle,
        built.events,
        new SequentialIds(),
        built.clock,
        built.staffService,
        models.floorRules,
        models.leadAnswerText,
        built.journal,
        models.taskLifecycle,
        built.taskCardBoard,
        models.taskCards,
        built.spec,
        built.specChanges,
        models.specChangeText,
        models.specText,
        models.intendedChanges,
      );
      await restartedLead.load();
      const restarted = new FloorDirector(
        restartedLead,
        built.floors,
        built.staff,
        built.journal,
        built.tasksService,
        built.clock,
        models.leadWatch,
        models.taskLifecycle,
        built.taskCardBoard,
        models.taskCards,
        models.taskOverlaps,
        built.spec,
        built.specChanges,
        models.specChangeText,
      );

      // Act
      await restarted.watch();

      // Assert
      expect(built.send.mock.calls.map(([taskId]) => taskId)).toEqual(['desk']);
    });

    it('opens a desk for a director who has none open, and tells them there', async () => {
      // Arrange
      const built = office([
        { ...FAILED, failure: undefined },
        { ...DESK, status: 'closed' },
      ]);

      // Act
      await built.director.watch();

      // Assert
      const [opened] = desks(built);
      expect({
        desks: desks(built),
        sent: built.send.mock.calls,
        helped: helped(built),
      }).toEqual({
        desks: [{ id: opened?.id, staffId: 'staff-9', prompt: DESK_TITLE }],
        sent: [
          [
            opened?.id,
            `[Office] Rita's task "Fix the bug" (lead-1) looks blocked: the task failed. Look with floor_tasks, help with floor_message or leads_restart, or ask the user.`,
          ],
        ],
        helped: [`lead-1 failed ${ago(1000)}`],
      });
    });

    it('tells the director at their desk even when they have newer tasks open', async () => {
      // Arrange
      const built = office([
        FAILED,
        DESK,
        { ...DESK, id: 'newer', desk: undefined, createdAt: ago(-5000) },
      ]);

      // Act
      await built.director.watch();

      // Assert
      expect(built.send.mock.calls.map(([taskId]) => taskId)).toEqual(['desk']);
    });

    it('tells again on the next round what it could not tell', async () => {
      // Arrange
      const noDesk = office([FAILED]);
      vi.spyOn(noDesk.tasksService, 'deskOf').mockResolvedValue(Fail(new StorageFailure('disk')));
      const deskFails = office([FAILED, DESK]);
      deskFails.send.mockResolvedValueOnce(Fail(new StorageFailure('disk')));

      // Act
      await noDesk.director.watch();
      await deskFails.director.watch();
      await deskFails.director.watch();

      // Assert
      expect({ noDesk: helped(noDesk), deskFails: deskFails.send.mock.calls.length }).toEqual({
        noDesk: [],
        deskFails: 2,
      });
    });

    it('does nothing on a floor without a director, or whose director left', async () => {
      // Arrange
      const without = office([FAILED, DESK], null);
      const left = office([FAILED, DESK], 'staff-7');

      // Act
      await without.director.watch();
      await left.director.watch();

      // Assert
      expect([without.send.mock.calls, left.send.mock.calls]).toEqual([[], []]);
    });

    it('runs one round at a time, and names a lead by type when the office cannot read its people', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      built.staff.failOn('list', new StorageFailure('disk'));
      const broken = office([FAILED, DESK]);
      broken.floors.failOn('list', new StorageFailure('disk'));

      // Act
      await Promise.all([built.director.watch(), built.director.watch()]);
      await broken.director.watch();

      // Assert
      expect({
        sent: built.send.mock.calls.map(([, text]) => text.split(' (')[0]),
        broken: broken.send.mock.calls,
      }).toEqual({
        sent: [`[Office] software-engineer's task "Fix the bug"`],
        broken: [],
      });
    });
  });

  describe('overlaps', () => {
    const card = (
      taskId: string,
      files: readonly string[],
      parentTaskId?: string,
      requirements: readonly string[] = [],
    ): TaskCard => ({
      taskId,
      title: `Task ${taskId}`,
      status: 'working',
      ...(parentTaskId ? { parentTaskId } : {}),
      rootTaskId: parentTaskId ?? taskId,
      runMode: 'manual',
      person: 'Rita',
      type: 'Software engineer',
      goal: `Goal of ${taskId}`,
      direction: [],
      files,
      requirements,
    });
    const conflicts = (built: ReturnType<typeof office>) =>
      built.lead
        .list()
        .filter((entry) => entry.kind === 'conflict')
        .map((entry) => entry.key);
    const withCards = (cards: TaskCard[]) => {
      const built = office([DESK], 'staff-9', { spec: [CHECKOUT] });
      const cardsOf = vi
        .spyOn(built.taskCardBoard, 'cardsOf')
        .mockImplementation(async () => cards);
      return { built, cards, cardsOf };
    };

    describe('happy path', () => {
      it('tells the desk once about two trees that share files, naming both tasks and the files, and not about a task and its sub-task', async () => {
        // Arrange
        const { built } = withCards([
          card('a', ['src/a.ts', 'src/b.ts']),
          card('a-1', ['src/a.ts'], 'a'),
          card('b', ['src/a.ts', 'src/c.ts']),
        ]);

        // Act
        await built.director.watch();
        await built.director.watch();

        // Assert
        expect({ sent: built.send.mock.calls, conflicts: conflicts(built) }).toEqual({
          sent: [
            [
              'desk',
              [
                '[Office] These tasks work on the same files or requirements:',
                models.taskCards.describe(card('a', ['src/a.ts', 'src/b.ts'])),
                models.taskCards.describe(card('b', ['src/a.ts', 'src/c.ts'])),
                'Shared files: src/a.ts',
                'Look with floor_tasks and tell them how to share the work with floor_message, or ask the user.',
              ].join('\n\n'),
            ],
          ],
          conflicts: ['a|b'],
        });
      });

      it.each([
        [
          'requirements only, a requirement gone from the spec by its id alone',
          [],
          ['req-1', 'req-404'],
          ['Shared requirements: req-1 Pay by card, req-404'],
        ],
        [
          'files and requirements',
          ['src/a.ts'],
          ['req-2'],
          ['Shared files: src/a.ts', 'Shared requirements: req-2 Receipts'],
        ],
      ])(
        'tells the desk about two trees that share %s',
        async (_name, files, requirements, shared) => {
          // Arrange
          const { built } = withCards([
            card('a', files, undefined, requirements),
            card('b', files, undefined, requirements),
          ]);
          await built.spec.load();

          // Act
          await built.director.watch();

          // Assert
          expect(built.send.mock.calls).toEqual([
            [
              'desk',
              [
                '[Office] These tasks work on the same files or requirements:',
                models.taskCards.describe(card('a', files, undefined, requirements)),
                models.taskCards.describe(card('b', files, undefined, requirements)),
                ...shared,
                'Look with floor_tasks and tell them how to share the work with floor_message, or ask the user.',
              ].join('\n\n'),
            ],
          ]);
        },
      );

      it('lists at most twenty of the shared files', async () => {
        // Arrange
        const files = Array.from({ length: 25 }, (_, i) => `f${String(i).padStart(2, '0')}.ts`);
        const { built } = withCards([card('a', files), card('b', files)]);

        // Act
        await built.director.watch();

        // Assert
        const shared = String(built.send.mock.calls[0]?.[1]).split('\n\n').at(-2);
        expect(shared).toBe(`Shared files: ${files.slice(0, 20).join(', ')}`);
      });

      it('tells once about a pair that shared files and then shares requirements too', async () => {
        // Arrange
        const { built, cards } = withCards([card('a', ['x.ts']), card('b', ['x.ts'])]);
        await built.spec.load();

        // Act
        await built.director.watch();
        cards.splice(
          0,
          cards.length,
          card('a', ['x.ts'], undefined, ['req-1']),
          card('b', ['x.ts'], undefined, ['req-1']),
        );
        await built.director.watch();

        // Assert
        expect({ sent: built.send.mock.calls.length, conflicts: conflicts(built) }).toEqual({
          sent: 1,
          conflicts: ['a|b'],
        });
      });

      it('does not tell again after the office restarts, and tells again when the overlap ended and came back', async () => {
        // Arrange
        const { built, cards } = withCards([card('a', ['x.ts']), card('b', ['x.ts'])]);
        await built.director.watch();
        const restartedLead = new FloorLead(
          built.floors,
          built.staff,
          built.agentTypes,
          built.rules,
          built.leadRecords,
          built.oracle,
          built.events,
          new SequentialIds(),
          built.clock,
          built.staffService,
          models.floorRules,
          models.leadAnswerText,
          built.journal,
          models.taskLifecycle,
          built.taskCardBoard,
          models.taskCards,
          built.spec,
          built.specChanges,
          models.specChangeText,
          models.specText,
          models.intendedChanges,
        );
        await restartedLead.load();
        const restarted = new FloorDirector(
          restartedLead,
          built.floors,
          built.staff,
          built.journal,
          built.tasksService,
          built.clock,
          models.leadWatch,
          models.taskLifecycle,
          built.taskCardBoard,
          models.taskCards,
          models.taskOverlaps,
          built.spec,
          built.specChanges,
          models.specChangeText,
        );
        await restarted.watch();
        const afterRestart = built.send.mock.calls.length;
        cards.splice(0, cards.length, card('a', ['x.ts']), card('b', ['y.ts']));
        await restarted.watch();
        const whileApart = conflicts({ ...built, lead: restartedLead });
        await flush();
        const stored = (await built.leadRecords.list())[0]?.filter((e) => e.kind === 'conflict');
        cards.splice(0, cards.length, card('a', ['x.ts']), card('b', ['x.ts']));
        await restarted.watch();

        // Assert
        expect({
          afterRestart,
          whileApart,
          stored,
          total: built.send.mock.calls.length,
          conflicts: restartedLead
            .list()
            .filter((e) => e.kind === 'conflict')
            .map((e) => e.key),
        }).toEqual({
          afterRestart: 1,
          whileApart: [],
          stored: [],
          total: 2,
          conflicts: ['a|b'],
        });
      });

      it('tells a director hired after the fired one about an overlap that is still on', async () => {
        // Arrange
        const { built } = withCards([card('a', ['x.ts']), card('b', ['x.ts'])]);
        await built.director.watch();
        await built.staffService.fire('staff-9');
        const [hired] = await built.director.hire('floor-1');

        // Act
        await built.director.watch();

        // Assert
        const [newDesk] = desks(built);
        expect({
          newDesk: newDesk?.staffId,
          sentTo: built.send.mock.calls.map(([taskId]) => taskId),
          conflicts: built.lead
            .list()
            .filter((entry) => entry.kind === 'conflict')
            .map((entry) => entry.leadId),
        }).toEqual({
          newDesk: hired?.id,
          sentTo: ['desk', newDesk?.id],
          conflicts: [hired?.id],
        });
      });

      it('keeps the overlap in the seat log by the other task’s title, and knows an entry kept by its key alone', async () => {
        // Arrange
        const { built } = withCards([card('a', ['x.ts']), card('b', ['x.ts'])]);
        const old = office([DESK]);
        vi.spyOn(old.taskCardBoard, 'cardsOf').mockResolvedValue([
          card('a', ['x.ts']),
          card('b', ['x.ts']),
        ]);
        await old.leadRecords.save({
          id: 'old-conflict',
          floorId: 'floor-1',
          at: TEST_NOW,
          kind: 'conflict',
          leadId: 'staff-9',
          leadName: 'Dora',
          taskId: 'a',
          taskTitle: 'Task a',
          text: 'a|b',
        });
        await old.lead.load();

        // Act
        await built.director.watch();
        await old.director.watch();

        // Assert
        expect({
          entry: built.lead
            .list()
            .filter((entry) => entry.kind === 'conflict')
            .map(({ taskId, taskTitle, text, key }) => ({ taskId, taskTitle, text, key })),
          oldSent: old.send.mock.calls.length,
        }).toEqual({
          entry: [{ taskId: 'a', taskTitle: 'Task a', text: 'Task b', key: 'a|b' }],
          oldSent: 0,
        });
      });
    });

    describe('error handling', () => {
      it('tells again on the next round what it could not tell', async () => {
        // Arrange
        const { built } = withCards([card('a', ['x.ts']), card('b', ['x.ts'])]);
        built.send.mockResolvedValueOnce(
          Fail(new InvalidTaskTransitionFailure('desk', 'working', 'send')),
        );

        // Act
        await built.director.watch();
        const afterFailure = conflicts(built);
        await built.director.watch();

        // Assert
        expect({
          afterFailure,
          conflicts: conflicts(built),
          sent: built.send.mock.calls.length,
        }).toEqual({
          afterFailure: [],
          conflicts: ['a|b'],
          sent: 2,
        });
      });
    });
  });

  describe('the contradiction check', () => {
    const LEAD = aTask({ id: 'lead-1', title: 'Fix the bug', status: 'working' });
    const CHANGE: SpecChange = {
      id: 'lead-1',
      floorId: 'floor-1',
      deltas: [
        {
          id: 'dlt-1',
          kind: 'change',
          capabilityId: 'cap-1',
          requirementId: 'req-1',
          title: 'Pay by card or debit card',
          statement: 'A buyer pays with a card.',
          scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
          base: CHECKOUT.requirements[0]!,
        },
      ],
      marks: [],
      createdAt: ago(1000),
      updatedAt: ago(1000),
    };
    const ANSWER = 'CONTRADICTS scn-7: receipts would stop';

    async function checking(tasks: readonly Task[] = [DESK, LEAD]) {
      const built = office(tasks, 'staff-9', { spec: [CHECKOUT], specChanges: [CHANGE] });
      await built.spec.load();
      await built.specChanges.load();
      return built;
    }

    const contradictions = (built: Awaited<ReturnType<typeof checking>>) =>
      built.lead
        .list()
        .filter((entry) => entry.kind === 'contradiction')
        .map(({ taskId, taskTitle, staffId, text }) => ({ taskId, taskTitle, staffId, text }));

    describe('happy path', () => {
      it("tells the task's lead about the scenarios its change may contradict, and keeps it in the seat log", async () => {
        // Arrange
        const built = await checking();

        // Act
        const check = built.director.checkChange('lead-1', CHANGE.updatedAt);
        await answerOracle(built, ANSWER);
        await check;

        // Assert
        expect({ sent: built.send.mock.calls, logged: contradictions(built) }).toEqual({
          sent: [
            [
              'lead-1',
              "[Dora, the floor director] Your intended change may contradict the floor's spec:\n" +
                '- scn-7 When an order is paid, then a receipt is sent: receipts would stop\n' +
                'If the change should alter those scenarios, add them to it with spec_intend; otherwise keep to them.',
            ],
          ],
          logged: [
            { taskId: 'lead-1', taskTitle: 'Fix the bug', staffId: 'staff-1', text: 'scn-7' },
          ],
        });
      });
    });

    describe('error handling', () => {
      it('drops an answer that arrives after the lead replaced the change, or after it went', async () => {
        // Arrange
        const replaced = await checking();
        const gone = await checking();

        // Act
        const replacing = replaced.director.checkChange('lead-1', CHANGE.updatedAt);
        await vi.waitFor(() => expect(replaced.oracleRuntime.sessions).toHaveLength(1));
        await replaced.specChanges.intend(LEAD, [
          { kind: 'remove', requirement: 'req-2', why: 'Receipts go by email now.' },
        ]);
        await answerOracle(replaced, ANSWER);
        await replacing;
        const going = gone.director.checkChange('lead-1', CHANGE.updatedAt);
        await vi.waitFor(() => expect(gone.oracleRuntime.sessions).toHaveLength(1));
        await gone.specChanges.discard('lead-1');
        await answerOracle(gone, ANSWER);
        await going;

        // Assert
        expect({
          sent: [replaced, gone].map((each) => each.send.mock.calls.length),
          logged: [replaced, gone].map((each) => contradictions(each)),
        }).toEqual({ sent: [0, 0], logged: [[], []] });
      });

      it('tells nothing when the director left while they checked', async () => {
        // Arrange
        const built = await checking();
        vi.spyOn(built.lead, 'contradiction').mockImplementation(async () => {
          await built.staffService.fire('staff-9');
          return [
            { scenario: CHECKOUT.requirements[1]!.scenarios[0]!, why: 'receipts would stop' },
          ];
        });

        // Act
        await built.director.checkChange('lead-1', CHANGE.updatedAt);

        // Assert
        expect({ sent: built.send.mock.calls.length, logged: contradictions(built) }).toEqual({
          sent: 0,
          logged: [],
        });
      });

      it('asks nothing for a change already replaced, a task that is gone, or a floor without a director', async () => {
        // Arrange
        const built = await checking();
        const taskless = await checking([DESK]);
        const directorless = office([LEAD], null, { spec: [CHECKOUT], specChanges: [CHANGE] });
        await directorless.spec.load();
        await directorless.specChanges.load();

        // Act
        await built.director.checkChange('lead-1', ago(5000));
        await built.director.checkChange('missing', CHANGE.updatedAt);
        await taskless.director.checkChange('lead-1', CHANGE.updatedAt);
        await directorless.director.checkChange('lead-1', CHANGE.updatedAt);

        // Assert
        expect(
          [built, taskless, directorless].map((each) => ({
            asked: each.oracleRuntime.sessions.length,
            sent: each.send.mock.calls.length,
          })),
        ).toEqual([
          { asked: 0, sent: 0 },
          { asked: 0, sent: 0 },
          { asked: 0, sent: 0 },
        ]);
      });

      it('tells nothing when the director finds no contradiction, and logs nothing when the message cannot go', async () => {
        // Arrange
        const none = await checking();
        const unsent = await checking();
        unsent.send.mockResolvedValueOnce(
          Fail(new InvalidTaskTransitionFailure('lead-1', 'closed', 'send')),
        );

        // Act
        const checkingNone = none.director.checkChange('lead-1', CHANGE.updatedAt);
        await answerOracle(none, 'NONE');
        await checkingNone;
        const checkingUnsent = unsent.director.checkChange('lead-1', CHANGE.updatedAt);
        await answerOracle(unsent, ANSWER);
        await checkingUnsent;

        // Assert
        expect({
          sent: [none, unsent].map((each) => each.send.mock.calls.length),
          logged: [none, unsent].map((each) => contradictions(each)),
        }).toEqual({ sent: [0, 1], logged: [[], []] });
      });
    });
  });

  describe('the desk', () => {
    it('opens the desk when a director is hired', async () => {
      // Arrange
      const built = office([], null);

      // Act
      const [hired, failure] = await built.director.hire('floor-1');

      // Assert
      expect({
        failure,
        lead: built.floors.find('floor-1')?.lead?.staffId,
        desks: desks(built).map(({ staffId, prompt }) => ({ staffId, prompt })),
      }).toEqual({
        failure: undefined,
        lead: hired?.id,
        desks: [{ staffId: hired?.id, prompt: DESK_TITLE }],
      });
    });

    it('opens one desk when the hire and the watch open it at once', async () => {
      // Arrange
      const built = office([], null);
      const hiring = built.director.hire('floor-1');
      await vi.waitFor(() => expect(built.floors.find('floor-1')?.lead).toBeDefined());

      // Act
      const [[hired]] = await Promise.all([
        hiring,
        built.director.openDesks(),
        built.director.openDesks(),
      ]);

      // Assert
      expect(desks(built).map(({ staffId }) => staffId)).toEqual([hired?.id]);
    });

    it('opens one desk when many ask for it at once', async () => {
      // Arrange
      const built = office([]);

      // Act
      const results = await Promise.all([
        built.director.desk('floor-1'),
        built.director.desk('floor-1'),
        built.director.openDesks(),
      ]);

      // Assert
      const [opened] = desks(built);
      expect({
        desks: desks(built).length,
        given: results.slice(0, 2).map((result) => result?.[0]?.id),
      }).toEqual({ desks: 1, given: [opened?.id, opened?.id] });
    });

    it('opens no desk when the director could not be hired', async () => {
      // Arrange
      const built = office([]);

      // Act
      const [, failure] = await built.director.hire('floor-1');

      // Assert
      expect({ failure, desks: desks(built) }).toEqual({
        failure: new FloorHasLeadFailure('floor-1'),
        desks: [],
      });
    });

    it('opens a desk for a director seated before desks, once, and leaves their seat as it is', async () => {
      // Arrange
      const built = office([aTask({ id: 'older', staffId: 'staff-9', status: 'idle' })]);
      const before = built.floors.find('floor-1');

      // Act
      await built.director.openDesks();
      await built.director.openDesks();

      // Assert
      expect({
        desks: built.journal
          .all()
          .filter((task) => task.desk)
          .map(({ staffId, agentTypeId }) => `${staffId} ${agentTypeId}`),
        floor: built.floors.find('floor-1'),
        dora: built.staff.find('staff-9'),
      }).toEqual({
        desks: ['staff-9 unit-director'],
        floor: before,
        dora: DORA,
      });
    });

    it('gives the open desk, none on a floor without a director, and says when it cannot open one', async () => {
      // Arrange
      const withDesk = office([DESK]);
      const without = office([], null);
      const broken = office([]);
      vi.spyOn(broken.tasksService, 'deskOf').mockResolvedValue(Fail(new StorageFailure('disk')));

      // Act
      const results = [
        await withDesk.director.desk('floor-1'),
        await without.director.desk('floor-1'),
        await broken.director.desk('floor-1'),
      ];

      // Assert
      expect(results.map(([task, failure]) => task?.id ?? failure)).toEqual([
        'desk',
        undefined,
        new StorageFailure('disk'),
      ]);
    });
  });

  describe("the director's tools", () => {
    const PART = aTask({
      id: 'part',
      parentTaskId: 'lead-2',
      staffId: 'staff-1',
      status: 'working',
    });
    const LEAD = aTask({ id: 'lead-2', title: 'Ship it', status: 'idle' });

    it('lists the open tasks of the floor as cards, with why they look blocked and the questions waiting on the user', async () => {
      // Arrange
      const asking = aTask({
        id: 'asking',
        title: 'Which one',
        status: 'idle',
        needsReply: [
          { text: 'A?', options: [] },
          { text: 'B?', options: [] },
        ],
        pendingPermission: { id: 'p', title: 'Run it', options: [], requestedAt: TEST_NOW },
      });
      const built = office([
        FAILED,
        LEAD,
        PART,
        asking,
        DESK,
        aTask({ id: 'done', status: 'closed' }),
        aTask({ id: 'elsewhere', floorId: 'floor-2' }),
      ]);

      // Act
      const [view, failure] = await built.director.tasks('desk');

      // Assert
      expect({
        failure,
        floorName: view?.floorName,
        director: view?.director,
        tasks: view?.tasks
          .map((each) => ({
            id: each.card.taskId,
            parent: each.card.parentTaskId,
            blocked: each.blocked,
            waiting: each.waiting,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      }).toEqual({
        failure: undefined,
        floorName: 'orders-api',
        director: 'Dora',
        tasks: [
          { id: 'asking', parent: undefined, blocked: undefined, waiting: 3 },
          { id: 'lead-1', parent: undefined, blocked: 'failed', waiting: 0 },
          { id: 'lead-2', parent: undefined, blocked: undefined, waiting: 0 },
          { id: 'part', parent: 'lead-2', blocked: undefined, waiting: 0 },
        ],
      });
    });

    it('works only for the director', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      const without = office([FAILED, DESK], null);

      // Act
      const results = [
        await built.director.tasks('lead-1'),
        await built.director.tasks('gone'),
        await without.director.tasks('desk'),
        await built.director.message('lead-1', 'lead-1', 'Hi'),
        await built.director.restart('lead-1', 'lead-1'),
        await built.director.startTask('lead-1', 'Do it'),
      ];

      // Assert
      expect(results.map(([, failure]) => failure)).toEqual([
        new NotFloorDirectorFailure('lead-1'),
        new NotFloorDirectorFailure('gone'),
        new NotFloorDirectorFailure('desk'),
        new NotFloorDirectorFailure('lead-1'),
        new NotFloorDirectorFailure('lead-1'),
        new NotFloorDirectorFailure('lead-1'),
      ]);
    });

    it('messages a task as the director, and keeps it in the seat log', async () => {
      // Arrange
      const built = office([LEAD, DESK]);

      // Act
      const [task, failure] = await built.director.message(
        'desk',
        'lead-2',
        ' Use the staging data. ',
      );
      await flush();

      // Assert
      expect({
        task: task?.id,
        failure,
        sent: built.send.mock.calls,
        log: built.lead.list().map(({ kind, taskId, text }) => ({ kind, taskId, text })),
      }).toEqual({
        task: 'lead-2',
        failure: undefined,
        sent: [['lead-2', '[Dora, the floor director]  Use the staging data. ']],
        log: [{ kind: 'messaged', taskId: 'lead-2', text: 'Use the staging data.' }],
      });
    });

    it('messages a sub-task, and a task still waiting for its person', async () => {
      // Arrange
      const { staffId: _nobody, ...waiting } = aTask({ id: 'waiting', status: 'queued' });
      const built = office([waiting, LEAD, PART, DESK]);

      // Act
      await built.director.message('desk', 'waiting', 'Start with the tests.');
      await built.director.message('desk', 'part', 'Use the fixture.');

      // Assert
      expect({
        sent: built.send.mock.calls.map(([taskId]) => taskId),
        log: built.lead.list().map(({ kind, taskId, staffId }) => ({ kind, taskId, staffId })),
      }).toEqual({
        sent: ['waiting', 'part'],
        log: [
          { kind: 'messaged', taskId: 'part', staffId: 'staff-1' },
          { kind: 'messaged', taskId: 'waiting', staffId: undefined },
        ],
      });
    });

    it('restarts a lead’s task, and keeps it in the seat log', async () => {
      // Arrange
      const built = office([FAILED, DESK]);

      // Act
      const [task, failure] = await built.director.restart('desk', 'lead-1');

      // Assert
      expect({
        task: task?.id,
        failure,
        restarted: built.restart.mock.calls,
        log: built.lead.list().map(({ kind, taskId }) => `${kind} ${taskId}`),
      }).toEqual({
        task: 'lead-1',
        failure: undefined,
        restarted: [['lead-1']],
        log: ['restarted lead-1'],
      });
    });

    it('starts a task for the user through the office’s triage, given by the director, and keeps it in the seat log', async () => {
      // Arrange
      const built = office([DESK]);
      const started = aTask({ id: 'new-task', title: 'Fix the login' });
      const create = vi
        .spyOn(built.tasksService, 'create')
        .mockResolvedValue(Ok({ task: started, outcome: 'assigned', also: [], notStarted: [] }));

      // Act
      const [task, failure] = await built.director.startTask('desk', 'Fix the login');

      // Assert
      expect({
        task: task?.id,
        failure,
        created: create.mock.calls,
        log: built.lead.list().map(({ kind, taskId, text }) => ({ kind, taskId, text })),
      }).toEqual({
        task: 'new-task',
        failure: undefined,
        created: [
          [
            {
              floorId: 'floor-1',
              prompt: 'Fix the login',
              target: { kind: 'auto' },
              givenByDirector: { staffId: 'staff-9', name: 'Dora' },
            },
          ],
        ],
        log: [{ kind: 'started', taskId: 'new-task', text: 'Fix the login' }],
      });
    });

    it('says when the office could not start the task', async () => {
      // Arrange
      const built = office([DESK]);
      vi.spyOn(built.tasksService, 'create').mockResolvedValue(Fail(new StorageFailure('disk')));

      // Act
      const [, failure] = await built.director.startTask('desk', 'Fix the login');

      // Assert
      expect({ failure, log: built.lead.list() }).toEqual({
        failure: new StorageFailure('disk'),
        log: [],
      });
    });

    it('acts only on the floor’s open tasks other than the director’s own, and says when the office could not', async () => {
      // Arrange
      const built = office([
        FAILED,
        LEAD,
        PART,
        DESK,
        aTask({ id: 'theirs', staffId: 'staff-9', agentTypeId: 'unit-director', status: 'idle' }),
        aTask({ id: 'done', status: 'closed' }),
        aTask({ id: 'elsewhere', floorId: 'floor-2' }),
      ]);
      const refused = new InvalidTaskTransitionFailure('lead-2', 'idle', 'restart');
      built.restart.mockResolvedValueOnce(Fail(refused));
      built.send.mockResolvedValueOnce(Fail(new StorageFailure('disk')));

      // Act
      const results = [
        await built.director.message('desk', 'desk', 'Hi'),
        await built.director.message('desk', 'theirs', 'Hi'),
        await built.director.message('desk', 'done', 'Hi'),
        await built.director.message('desk', 'elsewhere', 'Hi'),
        await built.director.restart('desk', 'part'),
        await built.director.restart('desk', 'gone'),
        await built.director.restart('desk', 'lead-2'),
        await built.director.message('desk', 'part', 'Hi'),
      ];

      // Assert
      expect({ failures: results.map(([, failure]) => failure), log: built.lead.list() }).toEqual({
        failures: [
          new NotALeadTaskFailure('desk'),
          new NotALeadTaskFailure('theirs'),
          new NotALeadTaskFailure('done'),
          new NotALeadTaskFailure('elsewhere'),
          new NotALeadTaskFailure('part'),
          new NotALeadTaskFailure('gone'),
          refused,
          new StorageFailure('disk'),
        ],
        log: [],
      });
    });
  });
});
