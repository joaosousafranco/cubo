import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { AlwaysNotOfferedFailure } from '../../models/AlwaysNotOfferedFailure';
import { CommandNotAllowedFailure } from '../../models/CommandNotAllowedFailure';
import type { Harness } from '../../models/Harness';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { LimitRefusedFailure } from '../../models/LimitRefusedFailure';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../models/OfficeAddresses';
import { OfficeAddressRefusedFailure } from '../../models/OfficeAddressRefusedFailure';
import type { ReviewInput } from '../../models/ReviewInput';
import type { Rule } from '../../models/Rule';
import type { PermissionRequest, Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { UncheckedRequests } from '../../models/UncheckedRequests';
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
import {
  VARIABLE_NAME_MAX,
  VARIABLE_NAME_REFUSAL,
  VariableNameRefusedFailure,
} from '../../models/VariableNameRefusedFailure';
import type { MachineAddresses } from '../../ports/MachineAddresses';
import type { ActingLog } from '../acting-log/ActingLog';
import type { FloorLead, MidTurnDecision } from '../floor-lead/FloorLead';
import type { RuleReviewer } from '../rule-reviewer/RuleReviewer';
import type { NewRule, RulesService } from '../rules-service/RulesService';
import type { SpecChangeService } from '../spec-change-service/SpecChangeService';
import { TaskJournal } from '../task-journal/TaskJournal';
import {
  ACTED_DETAIL_MAX,
  CARD_TITLE_MAX,
  type CommandToStart,
  type LimitKeeper,
  MAX_QUEUED_CARDS,
  PermissionDesk,
  QUEUE_FULL_REFUSAL,
  QUEUE_FULL_TOLD,
} from './PermissionDesk';

/** The id of the card on show. */
const cardOf = (journal: TaskJournal, taskId = 'task-1'): string =>
  journal.get(taskId)?.pendingPermission?.id ?? 'no-card';

const models = new TestModels();

/** The addresses of an office that listens on 4517 of this computer's loopback address. */
function officeAddresses(): OfficeAddresses {
  const addresses = new OfficeAddresses(
    mock<MachineAddresses>({ addresses: () => ['192.168.1.20'] }),
  );
  addresses.listening([4517], ['127.0.0.1']);
  return addresses;
}

const REQUEST = {
  id: 'p1',
  title: 'Run tests',
  toolKind: 'execute' as const,
  options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' as const }],
};

/** A desk whose agent types, acting log and limits are the ones given, or none that refuse or hear anything. */
function deskOf(
  journal: TaskJournal,
  clock: FixedClock,
  given: {
    readonly agentTypes?: InMemoryRepository<AgentType>;
    readonly goneAhead?: ActingLog['goneAhead'];
    readonly limits?: Pick<LimitKeeper, 'broken' | 'allowed'> &
      Partial<LimitKeeper & Pick<RulesService, 'add'>>;
    readonly answerMidTurn?: FloorLead['answerMidTurn'];
    readonly approved?: SpecChangeService['approved'];
  } = {},
): PermissionDesk {
  return new PermissionDesk(
    journal,
    clock,
    given.agentTypes ?? new InMemoryRepository<AgentType>(),
    mock<ActingLog>({ goneAhead: given.goneAhead ?? (() => undefined) }),
    mock<RulesService>({
      brokenByValue: () => undefined,
      ...(given.limits ?? { broken: async () => undefined, allowed: async () => undefined }),
    }),
    models.permissionPolicy,
    models.taskLifecycle,
    mock<SpecChangeService>({ approved: given.approved ?? (async () => undefined) }),
    officeAddresses(),
    new SequentialIds(),
    mock<FloorLead>({ answerMidTurn: given.answerMidTurn ?? (async () => ({ kind: 'user' })) }),
    new WrittenOutTexts(),
    models.exactRequests,
    models.requestKinds,
    mock<RuleReviewer>({ applies: () => false, forget: () => undefined }),
    new UncheckedRequests(models.browser),
    new InMemoryRepository<Harness>(),
  );
}

async function desk(tasks: Task[], given: Parameters<typeof deskOf>[2] = {}) {
  const clock = new FixedClock();
  const journal = new TaskJournal(
    new InMemoryRepository(tasks),
    new InMemoryTranscriptStore(),
    new RecordingEvents(),
    clock,
    new SequentialIds(),
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  await journal.load();
  return { journal, permissions: deskOf(journal, clock, given) };
}

describe('PermissionDesk', () => {
  describe('error handling', () => {
    it('cancels a request for an unknown task', async () => {
      const { permissions } = await desk([]);

      expect(await permissions.ask('nope', REQUEST, 'none')).toEqual({ outcome: 'cancelled' });
    });

    it('cancels a request that arrives when the task is not working', async () => {
      const { permissions } = await desk([aTask({ status: 'idle' })]);

      expect(await permissions.ask('task-1', REQUEST, 'none')).toEqual({ outcome: 'cancelled' });
    });

    it('refuses an option the request does not offer', async () => {
      const { journal, permissions } = await desk([aTask({ status: 'working' })]);
      void permissions.ask('task-1', REQUEST, 'none');
      await flush();

      const [, failure] = permissions.answer('task-1', cardOf(journal), 'maybe');

      expect(failure).toEqual(new UnknownPermissionOptionFailure('maybe'));
    });

    it('keeps only the once-options of a request, so the console never sees an always option', async () => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);

      // Act
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          options: [
            { id: 'forever', name: 'Always allow', kind: 'allow_always' },
            { id: 'ok', name: 'Allow', kind: 'allow_once' },
            { id: 'never', name: 'Never', kind: 'reject_always' },
            { id: 'no', name: 'Deny', kind: 'reject_once' },
          ],
        },
        'none',
      );
      await flush();

      // Assert
      expect(journal.get('task-1')!.pendingPermission!.options).toEqual([
        { id: 'ok', name: 'Allow', kind: 'allow_once' },
        { id: 'no', name: 'Deny', kind: 'reject_once' },
      ]);
    });

    it('drops a kind it does not know, keeping only the once-options', async () => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);

      // Act
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          options: [
            // A kind a later protocol version may add arrives off the wire: it is not shown or sent either.
            JSON.parse('{"id":"later","name":"Later","kind":"allow_later"}'),
            { id: 'ok', name: 'Allow', kind: 'allow_once' },
          ],
        },
        'none',
      );
      await flush();

      // Assert
      expect(journal.get('task-1')!.pendingPermission!.options).toEqual([
        { id: 'ok', name: 'Allow', kind: 'allow_once' },
      ]);
    });

    it('refuses at once a request that offers only always-options, and says so in the journal', async () => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);

      // Act
      const decision = await permissions.ask(
        'task-1',
        {
          ...REQUEST,
          options: [
            { id: 'forever', name: 'Always allow', kind: 'allow_always' },
            { id: 'never', name: 'Never', kind: 'reject_always' },
          ],
        },
        'none',
      );

      // Assert
      expect({
        decision,
        status: journal.get('task-1')!.status,
        pending: journal.get('task-1')!.pendingPermission,
        entries: ((await journal.transcript('task-1'))[0] ?? []).filter(
          (e) => e.kind === 'permission',
        ),
      }).toEqual({
        decision: { outcome: 'cancelled' },
        status: 'working',
        pending: undefined,
        entries: [
          expect.objectContaining({
            title: 'Run tests',
            outcome: 'auto-denied',
            rule: 'The agent offered no one-time answer.',
          }),
        ],
      });
    });

    it('refuses an answer that names an always option', async () => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          options: [
            { id: 'forever', name: 'Always allow', kind: 'allow_always' },
            { id: 'ok', name: 'Allow', kind: 'allow_once' },
          ],
        },
        'none',
      );
      await flush();

      // Act
      const [, failure] = permissions.answer('task-1', cardOf(journal), 'forever');

      // Assert
      expect(failure).toEqual(new UnknownPermissionOptionFailure('forever'));
      expect(journal.get('task-1')!.status).toBe('waiting');
    });

    it.each([
      [
        'its two one-time answers',
        [
          { id: 'same', name: 'Allow', kind: 'allow_once' as const },
          { id: 'same', name: 'Reject', kind: 'reject_once' as const },
        ],
      ],
      [
        'two answers that allow',
        [
          { id: 'same', name: 'Allow', kind: 'allow_once' as const },
          { id: 'same', name: 'Allow too', kind: 'allow_once' as const },
        ],
      ],
      [
        'an always answer and a one-time one',
        [
          { id: 'same', name: 'Always allow', kind: 'allow_always' as const },
          { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
          { id: 'same', name: 'Reject', kind: 'reject_once' as const },
        ],
      ],
      [
        'two always answers',
        [
          { id: 'same', name: 'Always allow', kind: 'allow_always' as const },
          { id: 'same', name: 'Never', kind: 'reject_always' as const },
          { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
        ],
      ],
    ])('refuses at once a request where %s share an id, and gives no pass', async (_, options) => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);
      const starts = { command: 'npm', args: ['test'] };

      // Act
      let decision: unknown;
      void permissions
        .ask('task-1', { ...REQUEST, options, starts }, 'none')
        .then((value) => (decision = value));
      await flush();
      const shown = journal.get('task-1')!.pendingPermission;
      const [transcript] = await journal.transcript('task-1');
      void permissions.commandToStart('task-1', {
        ...starts,
        cwd: '/work/task',
        taskFolder: '/work/task',
        env: {},
      });
      await flush();

      // Assert
      expect({ decision, shown, transcript }).toEqual({
        decision: { outcome: 'cancelled' },
        shown: undefined,
        transcript: [
          expect.objectContaining({
            title: 'Run tests',
            outcome: 'auto-denied',
            rule: 'The agent offered two answers under one id.',
          }),
        ],
      });
      expect(journal.get('task-1')!.pendingPermission?.title).toBe('npm test');
    });

    it('shows a plan approval only its once-options', async () => {
      // Arrange
      const { permissions, journal } = await desk([aTask({ status: 'working', runMode: 'plan' })]);

      // Act
      void permissions.ask(
        'task-1',
        {
          id: 'plan-1',
          title: 'Ready to code?',
          toolKind: 'switch_mode',
          options: [
            { id: 'auto', name: 'Yes, and auto-accept', kind: 'allow_always' },
            { id: 'manual', name: 'Yes, and approve edits manually', kind: 'allow_once' },
            { id: 'keep', name: 'No, keep planning', kind: 'reject_once' },
          ],
        },
        'none',
      );
      await flush();

      // Assert
      const pending = journal.get('task-1')!.pendingPermission!;
      expect({ plan: pending.planApproval, options: pending.options.map((o) => o.id) }).toEqual({
        plan: true,
        options: ['manual', 'keep'],
      });
    });

    it('refuses an answer when nothing is waiting and ignores a cancel', async () => {
      const { permissions, journal } = await desk([aTask({ status: 'working' })]);

      permissions.cancel('task-1');
      const [, failure] = permissions.answer('task-1', cardOf(journal), 'ok');

      expect(failure).toEqual(new NoPendingPermissionFailure('task-1'));
      expect(journal.get('task-1')!.status).toBe('working');
    });
  });

  describe('what an agent type may do', () => {
    it('refuses, before the run mode, what the task’s agent type may not do, and lets the rest through', async () => {
      // Arrange
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([
          aTask({ status: 'working', runMode: 'yolo' }),
          aTask({ id: 'other', agentTypeId: 'gone', status: 'working', runMode: 'yolo' }),
        ]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const agentTypes = new InMemoryRepository<AgentType>([anAgentType({ mayRun: false })]);
      const permissions = deskOf(journal, clock, { agentTypes });
      const run = {
        id: 'p-1',
        title: 'Run the tests',
        toolKind: 'execute' as const,
        options: [
          { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
          { id: 'no', name: 'No', kind: 'reject_once' as const },
        ],
      };

      // Act
      const refused = await permissions.ask('task-1', run, 'none');
      const read = await permissions.ask('task-1', { ...run, toolKind: 'read' }, 'none');
      const unknownType = await permissions.ask('other', run, 'none');

      // Assert
      expect({
        refused,
        read,
        unknownType,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? entry.outcome : entry.kind,
        ),
      }).toEqual({
        refused: { outcome: 'selected', optionId: 'no' },
        read: { outcome: 'selected', optionId: 'ok' },
        unknownType: { outcome: 'selected', optionId: 'ok' },
        entries: ['auto-denied', 'auto-allowed'],
      });
    });
  });

  describe('the office’s own address', () => {
    const options = [
      { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { id: 'no', name: 'No', kind: 'reject_once' as const },
    ];

    /** A task on autopilot, with a standing rule that allows everything, and the director asked if anything reaches it. */
    async function openDesk() {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working', levels: PRESET_LEVELS.autopilot })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const reached = vi.fn();
      const limits = {
        broken: async () => {
          reached('limits');
          return undefined;
        },
        allowed: async () => {
          reached('standing');
          return { title: 'Always allow everything' };
        },
      };
      return { journal, reached, permissions: deskOf(journal, clock, { limits }) };
    }

    it.each([
      ['fetch', 'Fetch http://127.0.0.1:4517/api/snapshot', undefined],
      ['fetch', 'Fetch', '{"url":"http://localhost:4517/api/commands/rules.add"}'],
      ['execute', 'curl http://localhost:4517/api/snapshot', undefined],
      ['execute', 'Run a command', 'curl -s 127.0.0.1:4517/api/snapshot'],
      ['execute', 'Run a command', 'curl http://192.168.1.20:4517/'],
    ] as const)(
      'denies a %s request that names it (%s), before limits, standing rules and the director',
      async (toolKind, title, detail) => {
        // Arrange
        const { journal, reached, permissions } = await openDesk();

        // Act
        const decision = await permissions.ask(
          'task-1',
          {
            id: 'p-1',
            title,
            toolKind,
            options,
            ...(detail ? { detail } : {}),
          },
          'none',
        );

        // Assert
        expect({
          decision,
          reached: reached.mock.calls,
          entries: ((await journal.transcript('task-1'))[0] ?? []).flatMap((entry) =>
            entry.kind === 'permission' ? [[entry.outcome, entry.rule]] : [],
          ),
        }).toEqual({
          decision: { outcome: 'selected', optionId: 'no' },
          reached: [],
          entries: [['auto-denied', OFFICE_ADDRESS_REFUSAL]],
        });
      },
    );

    it('refuses a fetch of it asked by words that only its reports say is a fetch', async () => {
      // Arrange
      const { permissions } = await openDesk();

      // Act
      const decision = await permissions.ask(
        'task-1',
        {
          id: 'p-1',
          title: 'Look it up',
          asAsked: { title: 'http://127.0.0.1:4517/api/snapshot' },
          reportedKind: 'fetch',
          options,
        },
        'none',
      );

      // Assert
      expect(decision).toEqual({ outcome: 'selected', optionId: 'no' });
    });

    it('cancels a request that names it when the request offers no way to refuse', async () => {
      // Arrange
      const { permissions } = await openDesk();

      // Act
      const decision = await permissions.ask(
        'task-1',
        {
          id: 'p-1',
          title: 'curl http://localhost:4517/',
          toolKind: 'execute',
          options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
        },
        'none',
      );

      // Assert
      expect(decision).toEqual({ outcome: 'cancelled' });
    });

    it('lets other local servers, other kinds of request and other addresses go ahead as before', async () => {
      // Arrange
      const { permissions } = await openDesk();
      const ask = (toolKind: 'fetch' | 'execute' | 'read', title: string) =>
        permissions.ask('task-1', { id: 'p-1', title, toolKind, options }, 'none');

      // Act
      const decisions = [
        await ask('fetch', 'Fetch http://127.0.0.1:5173/'),
        await ask('execute', 'curl https://example.com:4517/'),
        await ask('execute', 'npm test'),
        await ask('read', 'Read /tmp/http://127.0.0.1:4517/notes'),
      ];

      // Assert
      expect(decisions).toEqual(Array(4).fill({ outcome: 'selected', optionId: 'ok' }));
    });
  });

  describe('limits and the dial', () => {
    it('gives the limits a sub-task’s parent and where a move sends a file, and keeps neither on the card', async () => {
      // Arrange
      const broken = vi.fn(async () => undefined);
      const { journal, permissions } = await desk(
        [aTask({ id: 'parent' }), aTask({ status: 'working', parentTaskId: 'parent' })],
        { limits: { broken, allowed: async () => undefined } },
      );

      // Act
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          toolKind: 'move',
          locations: ['/w/a'],
          destinations: ['/w/b'],
        },
        'none',
      );
      await flush();

      // Assert
      expect(broken).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ destinations: ['/w/b'] }),
        expect.objectContaining({ id: 'parent' }),
      );
      expect(Object.keys(journal.get('task-1')!.pendingPermission!)).not.toEqual(
        expect.arrayContaining(['locations']),
      );
      expect(journal.get('task-1')!.pendingPermission).not.toHaveProperty('destinations');
    });

    it('matches “Always” by the locations a request gives, whatever other files it names', async () => {
      // Arrange
      const allowed = vi.fn<LimitKeeper['allowed']>(async () => undefined);
      const { permissions } = await desk([aTask({ status: 'working' })], {
        limits: { broken: async () => undefined, allowed },
      });
      const request = {
        ...REQUEST,
        title: 'npm test',
        locations: ['/w/a'],
        paths: ['/w/a', '/w/b'],
      };
      const input = { title: 'npm test', input: { command: 'npm test' } };

      // Act
      void permissions.ask('task-1', request, input);
      await flush();

      // Assert
      expect(allowed.mock.calls[0]![2]).toBe(
        models.exactRequests.ofRequest({ ...request, paths: ['/w/a'] }, input, "floor's folder"),
      );
    });

    async function dialed(levels = PRESET_LEVELS.balanced) {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working', levels })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const goneAhead = vi.fn();
      const limits = {
        broken: async (_task: Task, request: PermissionRequest) =>
          request.title.includes('--force') ? { title: 'Never force-push' } : undefined,
        allowed: async (_task: Task, request: PermissionRequest) =>
          request.title === 'npm test' ? { title: 'Always allow “npm test”' } : undefined,
      };
      const permissions = deskOf(journal, clock, { goneAhead, limits });
      return { journal, goneAhead, permissions };
    }
    const options = [
      { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { id: 'never', name: 'Never', kind: 'reject_once' as const },
    ];
    const run = (title: string, detail?: string) => ({
      id: 'p-1',
      title,
      toolKind: 'execute' as const,
      options,
      ...(detail ? { detail } : {}),
    });

    it('denies what breaks a limit before anything else, naming the rule', async () => {
      // Arrange
      const { journal, permissions } = await dialed(PRESET_LEVELS.autopilot);

      // Act
      const refused = await permissions.ask('task-1', run('git push --force'), 'none');
      const cancelled = await permissions.ask(
        'task-1',
        {
          ...run('git push --force'),
          options: [options[0]!],
        },
        'none',
      );

      // Assert
      expect({
        refused,
        cancelled,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? [entry.outcome, entry.rule] : entry.kind,
        ),
      }).toEqual({
        refused: { outcome: 'selected', optionId: 'never', limit: 'Never force-push' },
        cancelled: { outcome: 'cancelled', limit: 'Never force-push' },
        entries: [
          ['auto-denied', 'Never force-push'],
          ['auto-denied', 'Never force-push'],
        ],
      });
    });

    it('refuses a command about to start that breaks a limit, and lets another through', async () => {
      // Arrange
      const { journal, permissions, goneAhead } = await dialed(PRESET_LEVELS.autopilot);

      // Act
      const [, refused] = await permissions.checkCommand('task-1', {
        title: 'git push --force',
        command: 'git',
      });
      const [, passed] = await permissions.checkCommand('task-1', { title: 'ls' });
      const [, unknown] = await permissions.checkCommand('gone', { title: 'ls' });

      // Assert
      expect({
        refused,
        passed,
        unknown,
        waiting: journal.get('task-1')!.pendingPermission,
        goneAhead: goneAhead.mock.calls,
        entries: (await journal.transcript('task-1'))[0],
      }).toEqual({
        refused: new LimitRefusedFailure('Never force-push'),
        passed: undefined,
        unknown: new TaskNotFoundFailure('gone'),
        waiting: undefined,
        goneAhead: [],
        entries: [
          expect.objectContaining({
            kind: 'permission',
            title: 'git push --force',
            outcome: 'auto-denied',
            rule: 'Never force-push',
          }),
        ],
      });
    });

    it('cuts the refused command’s title as a tab’s is cut, and reads the whole command', async () => {
      // Arrange
      const { journal, permissions } = await dialed();
      const title = `git push ${'x'.repeat(100)} --force`;

      // Act
      const [, refused] = await permissions.checkCommand('task-1', { title });

      // Assert
      expect({ refused, entries: (await journal.transcript('task-1'))[0] }).toEqual({
        refused: new LimitRefusedFailure('Never force-push'),
        entries: [
          expect.objectContaining({ title: title.slice(0, 80), titleCut: title.length - 80 }),
        ],
      });
    });

    it('refuses a command about to start that names the office, before the limits and asking nobody', async () => {
      // Arrange
      const { journal } = await dialed();
      const broken = vi.fn(async () => ({ title: 'Never force-push' }));
      const permissions = deskOf(journal, new FixedClock(), {
        limits: { broken, allowed: async () => undefined },
      });
      const title = `curl -H "x: ${'x'.repeat(100)}" http://127.0.0.1:4517/api/snapshot`;

      // Act
      const [, refused] = await permissions.checkCommand('task-1', { title, command: 'curl' });

      // Assert
      expect({
        refused,
        limits: broken.mock.calls,
        waiting: journal.get('task-1')!.pendingPermission,
        entries: (await journal.transcript('task-1'))[0],
      }).toEqual({
        refused: new OfficeAddressRefusedFailure(),
        limits: [],
        waiting: undefined,
        entries: [
          expect.objectContaining({
            kind: 'permission',
            title: title.slice(0, 80),
            titleCut: title.length - 80,
            outcome: 'auto-denied',
            rule: OFFICE_ADDRESS_REFUSAL,
          }),
        ],
      });
    });

    it('refuses a command about to start that names the office once its carets are off', async () => {
      // Arrange
      const { journal } = await dialed();
      const permissions = deskOf(journal, new FixedClock());

      // Act
      const [, refused] = await permissions.checkCommand('task-1', {
        title: 'curl http://127.0.0^.1:4517/api/snapshot',
        caretless: ['curl http://127.0.0.1:4517/api/snapshot'],
      });

      // Assert
      expect(refused).toEqual(new OfficeAddressRefusedFailure());
    });

    it('refuses a request that names the office once its carets are off, asking nobody', async () => {
      // Arrange
      const { journal } = await dialed();
      const permissions = deskOf(journal, new FixedClock());

      // Act
      await permissions.ask(
        'task-1',
        {
          ...run('curl http://127.0.0^.1:4517/api/snapshot'),
          caretless: ['curl http://127.0.0.1:4517/api/snapshot'],
        },
        'none',
      );

      // Assert
      expect({
        waiting: journal.get('task-1')!.pendingPermission,
        entries: (await journal.transcript('task-1'))[0],
      }).toEqual({
        waiting: undefined,
        entries: [expect.objectContaining({ rule: OFFICE_ADDRESS_REFUSAL })],
      });
    });

    const words = {
      command: 'echo secret-command',
      commandContext: ['secret-context'],
      caretless: ['secret-caretless'],
      otherShell: true as const,
    };

    it('matches the command words against limits, and neither keeps them nor shows them', async () => {
      // Arrange
      const { journal } = await dialed();
      const broken = vi.fn(async () => undefined);
      const permissions = deskOf(journal, new FixedClock(), {
        limits: { broken, allowed: async () => undefined },
      });

      // Act
      void permissions.ask('task-1', { ...run('Run a command'), ...words }, 'none');
      await flush();

      // Assert
      expect(broken).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining(words),
        undefined,
      );
      expect(
        JSON.stringify([journal.get('task-1'), (await journal.transcript('task-1'))[0]]),
      ).not.toContain('secret-');
    });

    it('asks the director about a question without the command words', async () => {
      // Arrange
      const { journal } = await dialed();
      const answerMidTurn = vi.fn(async (): Promise<MidTurnDecision> => ({ kind: 'user' }));
      const permissions = deskOf(journal, new FixedClock(), { answerMidTurn });

      // Act
      void permissions.ask('task-1', { ...run('Which one?'), ...words, question: true }, 'none');
      await flush();

      // Assert
      expect(answerMidTurn).toHaveBeenCalledOnce();
      expect(JSON.stringify(answerMidTurn.mock.calls)).not.toContain('secret-');
    });

    it('always leaves an agent’s question to you, whatever the dial or the limits, and tells nobody it went ahead', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed(PRESET_LEVELS.autopilot);

      // Act
      const asking = permissions.ask(
        'task-1',
        { ...run('git push --force'), question: true },
        'none',
      );
      const waiting = journal.get('task-1')!.status;
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Assert
      expect({ waiting, decision: await asking, told: goneAhead.mock.calls.length }).toEqual({
        waiting: 'waiting',
        decision: { outcome: 'selected', optionId: 'ok' },
        told: 0,
      });
    });

    it('goes ahead with a request a standing rule allows, even when the dial asks, naming the rule', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed(PRESET_LEVELS.careful);

      // Act
      const decision = await permissions.ask('task-1', run('npm test'), 'none');

      // Assert
      expect({
        decision,
        told: goneAhead.mock.calls.length,
        entries: ((await journal.transcript('task-1'))[0] ?? []).map((entry) =>
          entry.kind === 'permission' ? [entry.outcome, entry.rule] : entry.kind,
        ),
      }).toEqual({
        decision: { outcome: 'selected', optionId: 'ok' },
        told: 1,
        entries: [['auto-allowed', 'Always allow “npm test”']],
      });
    });

    it('goes ahead with what the dial says to tell, and with what you allowed, and says so', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed();

      // Act
      const told = await permissions.ask(
        'task-1',
        run('git commit -m fix', 'in the worktree'),
        'none',
      );
      const asked = permissions.ask('task-1', run('npm install zod'), 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      const allowed = await asked;

      // Assert
      expect({
        told,
        allowed,
        gone: goneAhead.mock.calls.map(([action]) => [
          action.kind,
          action.level,
          action.title,
          action.detail,
        ]),
      }).toEqual({
        told: { outcome: 'selected', optionId: 'ok' },
        allowed: { outcome: 'selected', optionId: 'ok' },
        gone: [
          ['commit', 'tell', 'git commit -m fix', 'in the worktree'],
          ['network', 'ask', 'npm install zod', undefined],
        ],
      });
    });

    it('tells an outside action the dial lets go ahead, so it is listed in "Acting as you"', async () => {
      // Arrange
      const { goneAhead, permissions } = await dialed(PRESET_LEVELS.autopilot);
      const connectorWrite = {
        ...run('Tracker: create_issue'),
        toolKind: 'fetch' as const,
        actionKind: 'outside' as const,
      };

      // Act
      const told = await permissions.ask('task-1', connectorWrite, 'none');

      // Assert
      expect({
        told,
        gone: goneAhead.mock.calls.map(([action]) => [action.kind, action.level, action.title]),
      }).toEqual({
        told: { outcome: 'selected', optionId: 'ok' },
        gone: [['outside', 'tell', 'Tracker: create_issue']],
      });
    });

    it('says nothing when you refuse', async () => {
      // Arrange
      const { journal, goneAhead, permissions } = await dialed();

      // Act
      const asked = permissions.ask('task-1', run('npm install zod'), 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'never');
      await asked;

      // Assert
      expect(goneAhead).not.toHaveBeenCalled();
    });
  });

  describe('questions asked mid-turn', () => {
    const QUESTION = {
      id: 'permission-1',
      title: 'Which rounding?',
      question: true as const,
      options: [
        { id: 'choice:0', name: 'Per line', kind: 'allow_once' as const, recommended: true },
        { id: 'choice:1', name: 'Per invoice', kind: 'allow_once' as const },
        { id: 'decline', name: 'Decline', kind: 'reject_once' as const },
      ],
    };

    async function asked(
      answerMidTurn: FloorLead['answerMidTurn'],
      task: Task = aTask({ status: 'working' }),
    ) {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([task]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const director = vi.fn(answerMidTurn);
      return {
        journal,
        director,
        permissions: deskOf(journal, clock, { answerMidTurn: director }),
      };
    }

    /** A director whose answer the test gives when it wants. */
    function later() {
      let settle: (decision: MidTurnDecision) => void = () => undefined;
      const decision = new Promise<MidTurnDecision>((resolve) => {
        settle = resolve;
      });
      return { answerMidTurn: () => decision, settle };
    }

    describe('happy path', () => {
      it('gives the agent the option the director picks, and the transcript says the director answered', async () => {
        // Arrange
        const { journal, director, permissions } = await asked(async () => ({
          kind: 'answered',
          optionId: 'choice:1',
          by: 'Marta',
        }));

        // Act
        const decision = await permissions.ask('task-1', QUESTION, 'none');

        // Assert
        const [transcript] = await journal.transcript('task-1');
        expect({
          decision,
          asked: director.mock.calls[0]?.[1],
          status: journal.get('task-1')?.status,
          entry: transcript?.find((entry) => entry.kind === 'permission'),
        }).toEqual({
          decision: { outcome: 'selected', optionId: 'choice:1' },
          asked: { ...QUESTION, requestedAt: TEST_NOW, digest: expect.any(String) },
          status: 'working',
          entry: expect.objectContaining({
            kind: 'permission',
            outcome: 'allowed',
            optionName: 'Per invoice',
            question: true,
            answeredBy: 'Marta',
          }),
        });
      });

      it('waits for the user with the option the director leaned to recommended, and only that one', async () => {
        // Arrange
        const { journal, permissions } = await asked(async () => ({
          kind: 'user',
          recommendedOptionId: 'choice:1',
        }));

        // Act
        const asking = permissions.ask('task-1', QUESTION, 'none');
        await flush();
        const shown = journal.get('task-1')?.pendingPermission?.options;
        permissions.answer('task-1', cardOf(journal), 'choice:0');

        // Assert
        expect({ shown, decision: await asking }).toEqual({
          shown: [
            { id: 'choice:0', name: 'Per line', kind: 'allow_once' },
            { id: 'choice:1', name: 'Per invoice', kind: 'allow_once', recommended: true },
            { id: 'decline', name: 'Decline', kind: 'reject_once' },
          ],
          decision: { outcome: 'selected', optionId: 'choice:0' },
        });
      });

      it('leaves the question as it is when the director passes without leaning', async () => {
        // Arrange
        const { journal, permissions } = await asked(async () => ({ kind: 'user' }));

        // Act
        void permissions.ask('task-1', QUESTION, 'none');
        await flush();

        // Assert
        expect(journal.get('task-1')?.pendingPermission).toEqual({
          ...QUESTION,
          requestedAt: TEST_NOW,
          digest: expect.any(String),
        });
      });
    });

    describe('error handling', () => {
      it.each(['manual', 'plan'] as const)(
        'still gives the director the question of a default %s task',
        async (runMode) => {
          // Arrange
          const { journal, director, permissions } = await asked(
            async () => ({ kind: 'answered', optionId: 'choice:1', by: 'Marta' }),
            aTask({ status: 'working', runMode }),
          );

          // Act
          const decision = await permissions.ask('task-1', QUESTION, 'none');

          // Assert
          expect({
            decision,
            asked: director.mock.calls.length,
            status: journal.get('task-1')?.status,
          }).toEqual({
            decision: { outcome: 'selected', optionId: 'choice:1' },
            asked: 1,
            status: 'working',
          });
        },
      );

      it('drops the director’s answer and recommendation when the task was pinned to careful mode while it thought', async () => {
        // Arrange
        const answering = later();
        const recommending = later();
        const answered = await asked(answering.answerMidTurn);
        const recommended = await asked(recommending.answerMidTurn);
        void answered.permissions.ask('task-1', QUESTION, 'none');
        void recommended.permissions.ask('task-1', QUESTION, 'none');
        await flush();
        const pin = (journal: typeof answered.journal) =>
          journal.save({
            ...journal.get('task-1')!,
            repeat: {
              instruction: 'Watch',
              everySeconds: 600,
              paused: false,
              runs: 0,
              quietRuns: 0,
              onEvent: { sourceId: 's1', types: ['issue.opened'] },
            },
          });

        // Act
        pin(answered.journal);
        pin(recommended.journal);
        answering.settle({ kind: 'answered', optionId: 'choice:1', by: 'Marta' });
        recommending.settle({ kind: 'user', recommendedOptionId: 'choice:1' });
        await flush();

        // Assert
        expect({
          statuses: [answered, recommended].map((each) => each.journal.get('task-1')?.status),
          recommendedBy: recommended.journal
            .get('task-1')
            ?.pendingPermission?.options.filter((option) => option.recommended)
            .map((option) => option.id),
        }).toEqual({ statuses: ['waiting', 'waiting'], recommendedBy: ['choice:0'] });
      });

      it('drops the director’s answer when the task became a sub-task of an event automation while it thought', async () => {
        // Arrange
        const answering = later();
        const { journal, permissions } = await asked(answering.answerMidTurn);
        void permissions.ask('task-1', QUESTION, 'none');
        await flush();

        // Act
        journal.save(
          aTask({
            id: 'parent',
            status: 'working',
            repeat: {
              instruction: 'Watch',
              everySeconds: 600,
              paused: false,
              runs: 0,
              quietRuns: 0,
              onEvent: { sourceId: 's1', types: ['issue.opened'] },
            },
          }),
        );
        journal.save({ ...journal.get('task-1')!, parentTaskId: 'parent' });
        answering.settle({ kind: 'answered', optionId: 'choice:1', by: 'Marta' });
        await flush();

        // Assert
        expect(journal.get('task-1')?.status).toBe('waiting');
      });

      it('leaves the question unanswered when the task is gone while the director thinks', async () => {
        // Arrange
        const answering = later();
        const { journal, permissions } = await asked(answering.answerMidTurn);
        let settled = false;
        void permissions.ask('task-1', QUESTION, 'none').then(() => {
          settled = true;
        });
        await flush();

        // Act
        journal.remove('task-1');
        answering.settle({ kind: 'answered', optionId: 'choice:1', by: 'Marta' });
        await flush();

        // Assert
        expect(settled).toBe(false);
      });

      it('never asks the director about folder access, a question before the session, or a permission', async () => {
        // Arrange
        const access = {
          folder: '/work/orders-api',
          paths: ['/work/orders-api/.env'],
          more: 0,
          system: 'mac' as const,
        };
        const folder = await asked(async () => ({
          kind: 'answered',
          optionId: 'choice:0',
          by: 'Marta',
        }));
        const starting = await asked(
          async () => ({ kind: 'answered', optionId: 'choice:0', by: 'Marta' }),
          aTask({ status: 'starting' }),
        );
        const permission = await asked(async () => ({
          kind: 'answered',
          optionId: 'ok',
          by: 'Marta',
        }));

        // Act
        void folder.permissions.ask('task-1', { ...QUESTION, access }, 'none');
        void starting.permissions.ask('task-1', QUESTION, 'none');
        void permission.permissions.ask('task-1', REQUEST, 'none');
        await flush();

        // Assert
        expect({
          asked: [folder, starting, permission].map((each) => each.director.mock.calls.length),
          waiting: [folder, starting, permission].map((each) => each.journal.get('task-1')?.status),
        }).toEqual({ asked: [0, 0, 0], waiting: ['waiting', 'waiting', 'waiting'] });
      });

      it('keeps the user’s answer when the director answers late', async () => {
        // Arrange
        const director = later();
        const { journal, permissions } = await asked(
          // The late answer is to the first question; the director never answers the second.
          vi
            .fn<FloorLead['answerMidTurn']>(() => new Promise(() => undefined))
            .mockImplementationOnce(director.answerMidTurn),
        );

        // Act
        const asking = permissions.ask('task-1', QUESTION, 'none');
        permissions.answer('task-1', cardOf(journal), 'choice:0');
        const decision = await asking;
        const again = permissions.ask('task-1', { ...QUESTION, id: 'q-2' }, 'none');
        director.settle({ kind: 'answered', optionId: 'choice:1', by: 'Marta' });
        await flush();
        const waiting = journal.get('task-1')?.pendingPermission?.id;
        permissions.cancel('task-1');

        // Assert
        expect({ decision, waiting, again: await again }).toEqual({
          decision: { outcome: 'selected', optionId: 'choice:0' },
          waiting: 'permission-2',
          again: { outcome: 'cancelled' },
        });
      });

      it('leaves the question to the user when the director fails or the task stopped waiting', async () => {
        // Arrange
        const failing = await asked(async () => {
          throw new Error('gone');
        });
        const director = later();
        const moved = await asked(director.answerMidTurn);
        const cancelled = await asked(async () => ({ kind: 'user' }), aTask({ status: 'idle' }));

        // Act
        void failing.permissions.ask('task-1', QUESTION, 'none');
        void moved.permissions.ask('task-1', QUESTION, 'none');
        const refused = await cancelled.permissions.ask('task-1', QUESTION, 'none');
        moved.journal.save({ ...moved.journal.get('task-1')!, status: 'working' });
        director.settle({ kind: 'user', recommendedOptionId: 'choice:1' });
        await flush();

        // Assert
        expect({
          failing: failing.journal.get('task-1')?.status,
          moved: moved.journal.get('task-1')?.pendingPermission?.options[1]?.recommended,
          refused,
          askedCancelled: cancelled.director.mock.calls.length,
        }).toEqual({
          failing: 'waiting',
          moved: undefined,
          refused: { outcome: 'cancelled' },
          askedCancelled: 0,
        });
      });
    });
  });

  describe('an automation that starts on events', () => {
    const watching: Task['repeat'] = {
      instruction: 'Watch',
      everySeconds: 600,
      paused: false,
      runs: 0,
      quietRuns: 0,
      onEvent: { sourceId: 's1', types: ['issue.opened'] },
    };
    const options = [
      { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { id: 'no', name: 'Reject', kind: 'reject_once' as const },
    ];
    const asking = (title: string, toolKind: ToolKind, question?: true) => ({
      id: 'p-1',
      title,
      toolKind,
      options,
      ...(question ? { question } : {}),
    });

    async function pinnedOffice(
      tasks: Task[],
      answerMidTurn = vi.fn(async () => ({ kind: 'user' as const })),
    ) {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository(tasks),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const limits = {
        broken: async () => undefined,
        allowed: async () => ({ title: 'Allow all' }),
      };
      return {
        journal,
        answerMidTurn,
        permissions: deskOf(journal, clock, { limits, answerMidTurn }),
      };
    }

    /** Whether the request still waits for the user once the desk had its say. */
    async function waits(
      { permissions, journal }: { permissions: PermissionDesk; journal: TaskJournal },
      taskId: string,
      request: ReturnType<typeof asking>,
    ) {
      let settled = false;
      const asked = permissions.ask(taskId, request, 'none').then(() => {
        settled = true;
      });
      await flush();
      const waiting = !settled;
      if (waiting) permissions.answer(taskId, cardOf(journal, taskId), 'ok');
      await asked;
      return waiting;
    }

    it('asks for a command on autopilot, in the automation and in its sub-task, and leaves its stored mode as it was', async () => {
      // Arrange
      const automation = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        repeat: watching,
      });
      const sub = aTask({
        id: 'task-2',
        status: 'working',
        runMode: 'yolo',
        parentTaskId: 'task-1',
      });
      const { journal, permissions } = await pinnedOffice([automation, sub]);

      // Act
      const asks = [
        await waits({ permissions, journal }, 'task-1', {
          ...asking('npm test', 'execute'),
        }),
        await waits({ permissions, journal }, 'task-2', {
          ...asking('npm test', 'execute'),
        }),
      ];

      // Assert
      const { runMode, levels, planFirst } = journal.get('task-1')!;
      expect({ asks, stored: { runMode, levels, planFirst } }).toEqual({
        asks: [true, true],
        stored: { runMode: 'yolo', levels: undefined, planFirst: undefined },
      });
    });

    it('keeps asking in the round under way after the agent stops the repeat, in the task and in a sub-task started after', async () => {
      // Arrange
      const [taken] = models.repeat.takeEventRun(
        aTask({ id: 'task-1', status: 'idle', runMode: 'yolo', repeat: watching }),
        'event block',
        '2026-01-01T00:00:00.000Z',
      );
      const [stopped] = models.repeat.stopRepeating(taken!.task, '2026-01-01T00:00:01.000Z');
      const sub = aTask({
        id: 'task-2',
        status: 'working',
        runMode: 'yolo',
        parentTaskId: 'task-1',
      });
      const { journal, permissions } = await pinnedOffice([
        { ...stopped!, status: 'working' },
        sub,
      ]);

      // Act
      const asks = [
        await waits({ permissions, journal }, 'task-1', asking('npm test', 'execute')),
        await waits({ permissions, journal }, 'task-2', asking('npm test', 'execute')),
      ];

      // Assert
      expect({ stopped: stopped!.repeat, asks }).toEqual({
        stopped: undefined,
        asks: [true, true],
      });
    });

    it('lets a standing rule cover a read, and still asks for a command it would allow', async () => {
      // Arrange
      const automation = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        repeat: watching,
      });
      const { journal, permissions } = await pinnedOffice([automation]);

      // Act
      const read = await permissions.ask('task-1', asking('Read a.ts', 'read'), 'none');
      const run = await waits({ permissions, journal }, 'task-1', asking('npm test', 'execute'));

      // Assert
      expect({ read, run }).toEqual({ read: { outcome: 'selected', optionId: 'ok' }, run: true });
    });

    it.each(['execute', 'edit', 'delete', 'move', 'fetch', 'other'] as const)(
      'asks for a %s call even when a standing rule would allow it, and when the dial says go',
      async (toolKind) => {
        // Arrange
        const automation = aTask({
          id: 'task-1',
          status: 'working',
          runMode: 'yolo',
          repeat: watching,
        });
        const { journal, permissions } = await pinnedOffice([automation]);

        // Act
        const asked = await waits({ permissions, journal }, 'task-1', {
          ...asking('Do it', 'read'),
          toolKind,
        });

        // Assert
        expect(asked).toBe(true);
      },
    );

    it('asks for a read that the office marked as acting outside, even when a standing rule would allow it', async () => {
      // Arrange
      const automation = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        repeat: watching,
      });
      const { journal, permissions } = await pinnedOffice([automation]);
      const outside = { ...asking('Read a ticket', 'read'), actionKind: 'outside' as const };

      // Act
      const asked = await waits({ permissions, journal }, 'task-1', outside);

      // Assert
      expect(asked).toBe(true);
    });

    it('holds a sub-task of a sub-task of the automation to careful mode, too', async () => {
      // Arrange
      const automation = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        repeat: watching,
      });
      const child = aTask({ id: 'task-2', status: 'working', parentTaskId: 'task-1' });
      const grandchild = aTask({
        id: 'task-3',
        status: 'working',
        runMode: 'yolo',
        parentTaskId: 'task-2',
      });
      const { journal, permissions } = await pinnedOffice([automation, child, grandchild]);

      // Act
      const run = await waits({ permissions, journal }, 'task-3', asking('npm test', 'execute'));

      // Assert
      expect(run).toBe(true);
    });

    it.each([
      ['a task whose parent is gone', [{ id: 'task-1', parentTaskId: 'gone' }]],
      [
        'tasks that are each other’s parent',
        [
          { id: 'task-1', parentTaskId: 'task-2' },
          { id: 'task-2', parentTaskId: 'task-1' },
        ],
      ],
    ])('asks for a command, not only a read, for %s', async (_name, shapes) => {
      // Arrange
      const tasks = shapes.map((shape) => aTask({ status: 'working', runMode: 'yolo', ...shape }));
      const { journal, permissions } = await pinnedOffice(tasks);

      // Act
      const run = await waits({ permissions, journal }, 'task-1', asking('npm test', 'execute'));

      // Assert
      expect(run).toBe(true);
    });

    it('applies the task’s own dial again once the trigger is gone', async () => {
      // Arrange
      const plain = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        repeat: { ...watching, onEvent: undefined },
      });
      const { permissions } = await pinnedOffice([plain]);

      // Act
      const run = await permissions.ask('task-1', asking('npm test', 'execute'), 'none');

      // Assert
      expect(run).toEqual({ outcome: 'selected', optionId: 'ok' });
    });

    it('asks for everything, and trusts no standing rule, when its origin cannot be read', async () => {
      // Arrange
      const orphan = aTask({
        id: 'task-1',
        status: 'working',
        runMode: 'yolo',
        parentTaskId: 'gone',
      });
      const { journal, permissions } = await pinnedOffice([orphan]);

      // Act
      const read = await waits({ permissions, journal }, 'task-1', asking('Read a.ts', 'read'));

      // Assert
      expect(read).toBe(true);
    });

    it('never gives its questions to the floor’s director: only the user answers', async () => {
      // Arrange
      const automation = aTask({ id: 'task-1', status: 'working', repeat: watching });
      const free = aTask({ id: 'task-2', status: 'working' });
      const { journal, permissions, answerMidTurn } = await pinnedOffice([automation, free]);

      // Act
      const pinned = waits(
        { permissions, journal },
        'task-1',
        asking('Which one?', 'execute', true),
      );
      await pinned;
      const calls = answerMidTurn.mock.calls.length;
      const plain = waits(
        { permissions, journal },
        'task-2',
        asking('Which one?', 'execute', true),
      );
      await plain;

      // Assert
      expect({ calls, afterPlain: answerMidTurn.mock.calls.length }).toEqual({
        calls: 0,
        afterPlain: 1,
      });
    });
  });

  describe('plan approval', () => {
    const PLAN = {
      id: 'plan-1',
      title: 'Ready to code?',
      toolKind: 'switch_mode' as const,
      options: [
        { id: 'go', name: 'Yes', kind: 'allow_once' as const },
        { id: 'stay', name: 'Keep planning', kind: 'reject_once' as const },
      ],
    };

    async function planning(
      given: {
        readonly approved?: SpecChangeService['approved'];
        readonly standing?: boolean;
        readonly task?: Partial<Task>;
      } = {},
    ) {
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working', planFirst: true, ...given.task })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const approved = vi.fn(given.approved ?? (async () => undefined));
      const permissions = deskOf(journal, clock, {
        approved,
        limits: {
          broken: async () => undefined,
          allowed: async () => (given.standing ? { title: 'Always approve plans' } : undefined),
        },
      });
      return { journal, approved, permissions };
    }

    describe('happy path', () => {
      it('waits with a plan to approve marked as one, and no other request', async () => {
        // Arrange
        const plan = await planning();
        const other = await planning();

        // Act
        void plan.permissions.ask('task-1', PLAN, 'none');
        void other.permissions.ask(
          'task-1',
          { ...PLAN, toolKind: 'execute', title: 'npm i' },
          'none',
        );
        await flush();

        // Assert
        expect([
          plan.journal.get('task-1')?.pendingPermission?.planApproval,
          other.journal.get('task-1')?.pendingPermission?.planApproval,
        ]).toEqual([true, undefined]);
      });

      it('marks a plan to approve only on a top-level task, never on a sub-task or the desk', async () => {
        // Arrange
        const sub = await planning({ task: { parentTaskId: 'lead' } });
        const desk = await planning({ task: { desk: true } });

        // Act
        void sub.permissions.ask('task-1', PLAN, 'none');
        void desk.permissions.ask('task-1', PLAN, 'none');
        await flush();

        // Assert
        expect([
          sub.journal.get('task-1')?.pendingPermission?.planApproval,
          desk.journal.get('task-1')?.pendingPermission?.planApproval,
        ]).toEqual([undefined, undefined]);
      });

      it('approves the intended change when you allow the plan, and not when you refuse it', async () => {
        // Arrange
        const allowing = await planning();
        const refusing = await planning();

        // Act
        const allowed = allowing.permissions.ask('task-1', PLAN, 'none');
        const refused = refusing.permissions.ask('task-1', PLAN, 'none');
        await flush();
        allowing.permissions.answer('task-1', cardOf(allowing.journal), 'go');
        refusing.permissions.answer('task-1', cardOf(refusing.journal), 'stay');
        await Promise.all([allowed, refused]);
        await flush();

        // Assert
        expect({
          approved: allowing.approved.mock.calls.map(([task]) => task.id),
          refused: refusing.approved.mock.calls.length,
        }).toEqual({ approved: ['task-1'], refused: 0 });
      });

      it('stops showing the plan first once the plan is approved, however it was approved', async () => {
        // Arrange
        const asked = await planning();
        const standing = await planning({ standing: true });
        const refused = await planning();

        // Act
        const allowed = asked.permissions.ask('task-1', PLAN, 'none');
        const refusing = refused.permissions.ask('task-1', PLAN, 'none');
        await flush();
        asked.permissions.answer('task-1', cardOf(asked.journal), 'go');
        refused.permissions.answer('task-1', cardOf(refused.journal), 'stay');
        await Promise.all([allowed, refusing]);
        await standing.permissions.ask('task-1', PLAN, 'none');

        // Assert
        expect({
          asked: asked.journal.get('task-1')!.planFirst,
          standing: standing.journal.get('task-1')!.planFirst,
          refused: refused.journal.get('task-1')!.planFirst,
        }).toEqual({ asked: false, standing: false, refused: true });
      });

      it('approves the intended change when a standing rule approves the plan', async () => {
        // Arrange
        const { approved, permissions } = await planning({ standing: true });

        // Act
        const decision = await permissions.ask('task-1', PLAN, 'none');

        // Assert
        expect({ decision, approved: approved.mock.calls.map(([task]) => task.id) }).toEqual({
          decision: { outcome: 'selected', optionId: 'go' },
          approved: ['task-1'],
        });
      });
    });

    describe('error handling', () => {
      it('approves the plan even when its intended change cannot be approved', async () => {
        // Arrange
        const failing = async () => Promise.reject(new Error('disk'));
        const asked = await planning({ approved: failing });
        const standing = await planning({ approved: failing, standing: true });

        // Act
        const waiting = asked.permissions.ask('task-1', PLAN, 'none');
        await flush();
        const answered = asked.permissions.answer('task-1', cardOf(asked.journal), 'go');
        const decisions = await Promise.all([
          waiting,
          standing.permissions.ask('task-1', PLAN, 'none'),
        ]);
        await flush();

        // Assert
        expect({ answered: answered[1], decisions }).toEqual({
          answered: undefined,
          decisions: [
            { outcome: 'selected', optionId: 'go' },
            { outcome: 'selected', optionId: 'go' },
          ],
        });
      });
    });
  });

  describe('the full text of a request', () => {
    it('is in no stored task, transcript or director’s question, whether it waits or goes ahead', async () => {
      // Arrange
      const tasks = new InMemoryRepository([aTask({ status: 'working' })]);
      const transcripts = new InMemoryTranscriptStore();
      const clock = new FixedClock();
      const journal = new TaskJournal(
        tasks,
        transcripts,
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const answerMidTurn = vi.fn(async (): Promise<MidTurnDecision> => ({ kind: 'user' }));
      const permissions = deskOf(journal, clock, { answerMidTurn });
      const reviewInput = { title: 'Run tests', input: { command: 'only-for-the-reviewer' } };

      // Act
      void permissions.ask('task-1', REQUEST, reviewInput);
      await flush();
      const waiting = JSON.stringify([tasks.all(), journal.get('task-1')]);
      permissions.answer('task-1', cardOf(journal), 'ok');
      void permissions.ask('task-1', { ...REQUEST, question: true }, reviewInput);
      await flush();

      // Assert
      expect(answerMidTurn).toHaveBeenCalledOnce();
      expect(
        JSON.stringify([
          waiting,
          tasks.all(),
          await transcripts.load('floor-1', 'task-1'),
          answerMidTurn.mock.calls,
        ]),
      ).not.toContain('only-for-the-reviewer');
    });
  });

  describe('a command a harness starts in a terminal', () => {
    const START = {
      command: 'npm',
      args: ['test'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: {},
    };
    const ASKED = { ...REQUEST, starts: { command: 'npm', args: ['test'] } };

    async function working(overrides: Partial<Task> = {}) {
      return desk([aTask({ status: 'working', ...overrides })]);
    }
    const pendingOf = (journal: TaskJournal) => journal.get('task-1')!.pendingPermission;

    it.each([
      ['allows it', 'allow:terminal-1', undefined],
      ['refuses it', 'reject:terminal-1', 'denied'],
    ] as const)(
      'asks in a mode that asks, and starts it only if the person %s',
      async (_, option, reason) => {
        // Arrange
        const { journal, permissions } = await working();
        const starting = permissions.commandToStart('task-1', START);
        await flush();
        const card = pendingOf(journal);

        // Act
        permissions.answer('task-1', cardOf(journal), option);
        const [, refused] = await starting;

        // Assert
        expect({ card, refused }).toEqual({
          card: {
            id: 'permission-1',
            always: true,
            digest: expect.any(String),
            title: 'npm test',
            toolKind: 'execute',
            detail: JSON.stringify({ command: 'npm', args: ['test'], cwd: '/work/task' }, null, 2),
            options: [
              { id: 'allow:terminal-1', name: 'Allow', kind: 'allow_once' },
              { id: 'reject:terminal-1', name: 'Reject', kind: 'reject_once' },
            ],
            requestedAt: TEST_NOW,
          },
          refused: reason === undefined ? undefined : new CommandNotAllowedFailure(reason),
        });
      },
    );

    it('asks for a task an event trigger holds to careful, whatever its own mode', async () => {
      // Arrange
      const { journal, permissions } = await working({
        runMode: 'yolo',
        repeat: {
          instruction: 'Watch',
          everySeconds: 600,
          paused: false,
          runs: 0,
          quietRuns: 0,
          onEvent: { sourceId: 's1', types: ['issue.opened'] },
        },
      });

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe('npm test');
    });

    it('asks for a sub-task of an automation held to careful', async () => {
      // Arrange
      const parent = aTask({
        id: 'task-2',
        repeat: {
          instruction: 'Watch',
          everySeconds: 600,
          paused: false,
          runs: 0,
          quietRuns: 0,
          onEvent: { sourceId: 's1', types: ['issue.opened'] },
        },
      });
      const { journal, permissions } = await desk([
        aTask({ status: 'working', runMode: 'yolo', parentTaskId: 'task-2' }),
        parent,
      ]);

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe('npm test');
    });

    it('starts it without a word in a mode that does not ask', async () => {
      // Arrange
      const { journal, permissions } = await working({ runMode: 'yolo' });

      // Act
      const [, refused] = await permissions.commandToStart('task-1', START);

      // Assert
      expect({ refused, status: journal.get('task-1')!.status }).toEqual({ status: 'working' });
    });

    it('does not ask again for the command just allowed, once', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const asked = permissions.ask('task-1', ASKED, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      await asked;

      // Act
      const [, first] = await permissions.commandToStart('task-1', START);
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect({ first, again: pendingOf(journal)?.options[0]?.id }).toEqual({
        again: 'allow:terminal-1',
      });
    });

    it.each([
      ['other arguments', {}, { args: ['run', 'build'] }],
      ['another command', {}, { command: 'pnpm' }],
      ['a folder that is not the task’s', {}, { cwd: '/etc' }],
      ['another folder than the request named', { cwd: '/work/task/a' }, {}],
      ['another environment than the request gave', { env: { CI: '1' } }, { env: { CI: '0' } }],
      ['more environment than the request gave', { env: {} }, { env: { CI: '1' } }],
      ['variables where the request named none', {}, { env: { CI: '1' } }],
    ])('asks again for %s', async (_, asked, started) => {
      // Arrange
      const { journal, permissions } = await working();
      const allowed = permissions.ask(
        'task-1',
        {
          ...ASKED,
          starts: { ...ASKED.starts, ...asked },
        },
        'none',
      );
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      await allowed;

      // Act
      void permissions.commandToStart('task-1', { ...START, ...started });
      await flush();

      // Assert
      expect(pendingOf(journal)?.options[0]?.id).toBe('allow:terminal-1');
    });

    it('takes a folder and environment the request named as it named them', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const starts = { ...ASKED.starts, cwd: '/tmp/a', env: { CI: '1', A: '2' } };
      const allowed = permissions.ask('task-1', { ...ASKED, starts }, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      await allowed;

      // Act
      const [, refused] = await permissions.commandToStart('task-1', {
        ...START,
        cwd: '/tmp/a',
        env: { A: '2', CI: '1' },
      });

      // Assert
      expect(refused).toBeUndefined();
    });

    it.each([
      [
        'a refused request',
        async (permissions: PermissionDesk, card: string) => {
          permissions.answer('task-1', card, 'no');
        },
      ],
      [
        'a turn that ended since',
        async (permissions: PermissionDesk, card: string) => {
          permissions.answer('task-1', card, 'ok');
          permissions.turnEnded('task-1');
        },
      ],
    ])('keeps no pass from %s', async (_, then) => {
      // Arrange
      const { journal, permissions } = await working();
      const asked = permissions.ask(
        'task-1',
        {
          ...ASKED,
          options: [...ASKED.options, { id: 'no', name: 'No', kind: 'reject_once' as const }],
        },
        'none',
      );
      await flush();
      await then(permissions, cardOf(journal));
      await asked;

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pendingOf(journal)?.options[0]?.id).toBe('allow:terminal-1');
    });

    it('waits its turn behind a card already shown, and each gets its own answer', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const first = permissions.commandToStart('task-1', START);
      const second = permissions.commandToStart('task-1', { ...START, args: ['run', 'lint'] });
      await flush();
      const shownFirst = pendingOf(journal)?.title;
      const firstCard = cardOf(journal);

      // Act
      permissions.answer('task-1', firstCard, 'allow:terminal-1');
      const shownSecond = pendingOf(journal)?.title;
      const [, stale] = permissions.answer('task-1', firstCard, 'allow:terminal-1');
      permissions.answer('task-1', cardOf(journal), 'reject:terminal-2');
      const [[, one], [, two]] = await Promise.all([first, second]);

      // Assert
      expect({ shownFirst, shownSecond, stale, one, two }).toEqual({
        shownFirst: 'npm test',
        shownSecond: 'npm run lint',
        stale: new NoPendingPermissionFailure('task-1'),
        two: new CommandNotAllowedFailure('denied'),
      });
    });

    it('tells a request that waited its turn by its card, keeping the answers its harness offered', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const first = permissions.ask('task-1', REQUEST, 'none');
      const second = permissions.ask('task-1', { ...REQUEST, id: 'p2', title: 'Run lint' }, 'none');
      await flush();
      const firstCard = cardOf(journal);

      // Act
      permissions.answer('task-1', firstCard, 'ok');
      const [, stale] = permissions.answer('task-1', firstCard, 'ok');
      const offered = pendingOf(journal)!.options.map(({ id }) => id);
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Assert
      expect({ stale, offered, answers: await Promise.all([first, second]) }).toEqual({
        stale: new NoPendingPermissionFailure('task-1'),
        offered: ['ok'],
        answers: [
          { outcome: 'selected', optionId: 'ok' },
          { outcome: 'selected', optionId: 'ok' },
        ],
      });
    });

    it('cancels a request withdrawn while it still waits its turn', async () => {
      // Arrange
      const { permissions } = await working();
      const first = permissions.ask('task-1', REQUEST, 'none');
      const second = permissions.ask('task-1', { ...REQUEST, id: 'p2' }, 'none');
      await flush();

      // Act
      permissions.cancel('task-1');

      // Assert
      expect(await Promise.all([first, second])).toEqual([
        { outcome: 'cancelled' },
        { outcome: 'cancelled' },
      ]);
    });

    it.each([
      [
        'the task is stopped or interrupted',
        (permissions: PermissionDesk) => permissions.cancel('task-1'),
      ],
      ['its turn ends', (permissions: PermissionDesk) => permissions.turnEnded('task-1')],
    ])('starts nothing still waiting when %s', async (_, end) => {
      // Arrange
      const { permissions } = await working();
      const first = permissions.commandToStart('task-1', START);
      const second = permissions.commandToStart('task-1', START);
      await flush();

      // Act
      end(permissions);
      const [[, one], [, two]] = await Promise.all([first, second]);

      // Assert
      expect([one, two]).toEqual([
        new CommandNotAllowedFailure('withdrawn'),
        new CommandNotAllowedFailure('withdrawn'),
      ]);
    });

    it('starts nothing after a stop until the next turn, even in a mode that does not ask', async () => {
      // Arrange
      const { permissions } = await working({ runMode: 'yolo' });
      permissions.cancel('task-1');

      // Act
      const [, stopping] = await permissions.commandToStart('task-1', START);
      permissions.turnStarted('task-1');
      const [, next] = await permissions.commandToStart('task-1', START);

      // Assert
      expect({ stopping, next }).toEqual({ stopping: new CommandNotAllowedFailure('withdrawn') });
    });

    it('has nothing to wait for when no card waits', async () => {
      // Arrange
      const { permissions } = await working();

      // Act
      const cleared = permissions.cleared('task-1');

      // Assert
      await expect(cleared).resolves.toBeUndefined();
    });

    it.each(['stopped', 'failed', 'closed'] as const)(
      'refuses what a task that is %s asks, whatever its dial',
      async (status) => {
        // Arrange
        const { permissions } = await working({ status, runMode: 'yolo' });

        // Act
        const decision = await permissions.ask('task-1', REQUEST, 'none');

        // Assert
        expect(decision).toEqual({ outcome: 'cancelled' });
      },
    );

    it('may start again once a new start of a stopped task begins', async () => {
      // Arrange
      const { permissions } = await working({ runMode: 'yolo' });
      permissions.cancel('task-1');

      // Act
      permissions.startBegins('task-1');
      const [, failure] = await permissions.commandToStart('task-1', START);

      // Assert
      expect(failure).toBeUndefined();
    });

    it('says a card waits until it is answered or withdrawn', async () => {
      // Arrange
      const { permissions } = await working();
      const before = permissions.isAsking('task-1');
      void permissions.ask('task-1', REQUEST, 'none');
      await flush();
      const asking = permissions.isAsking('task-1');

      // Act
      permissions.cancel('task-1');

      // Assert
      expect([before, asking, permissions.isAsking('task-1')]).toEqual([false, true, false]);
    });

    it.each(['stopped', 'failed', 'closed'] as const)(
      'starts nothing for a task that is %s',
      async (status) => {
        // Arrange
        const { permissions } = await working({ status, runMode: 'yolo' });

        // Act
        const [, refused] = await permissions.commandToStart('task-1', START);

        // Assert
        expect(refused).toEqual(new CommandNotAllowedFailure('withdrawn'));
      },
    );

    it('refuses what would ask when no turn is running to ask in', async () => {
      // Arrange
      const { permissions } = await working({ status: 'idle' });

      // Act
      const [, refused] = await permissions.commandToStart('task-1', START);

      // Assert
      expect(refused).toEqual(new CommandNotAllowedFailure('withdrawn'));
    });

    it('lets a command you allowed for good start without asking', async () => {
      // Arrange
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working' })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const permissions = deskOf(journal, clock, {
        limits: {
          broken: async () => undefined,
          allowed: async () => ({ title: 'Always allow “npm test”', kind: 'exact' as const }),
        },
      });

      // Act
      const [, refused] = await permissions.commandToStart('task-1', START);

      // Assert
      expect(refused).toBeUndefined();
    });

    it('starts nothing for a task stopped while the rules were read', async () => {
      // Arrange
      const clock = new FixedClock();
      const journal = new TaskJournal(
        new InMemoryRepository([aTask({ status: 'working', runMode: 'yolo' })]),
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        clock,
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );
      await journal.load();
      const permissions: PermissionDesk = deskOf(journal, clock, {
        limits: {
          broken: async () => undefined,
          allowed: async () => {
            permissions.cancel('task-1');
            return undefined;
          },
        },
      });

      // Act
      const [, refused] = await permissions.commandToStart('task-1', START);

      // Assert
      expect(refused).toEqual(new CommandNotAllowedFailure('withdrawn'));
    });

    describe('with an environment', () => {
      async function limited() {
        const clock = new FixedClock();
        const journal = new TaskJournal(
          new InMemoryRepository([aTask({ status: 'working' })]),
          new InMemoryTranscriptStore(),
          new RecordingEvents(),
          clock,
          new SequentialIds(),
          models.taskLifecycle,
          models.agentActivities,
          models.transcript,
        );
        await journal.load();
        const permissions = deskOf(journal, clock, {
          limits: {
            broken: async () => undefined,
            allowed: async () => undefined,
            brokenByValue: (_place, value) =>
              value.includes('forbidden') ? { title: 'No forbidden' } : undefined,
          },
        });
        return { journal, permissions };
      }

      it('refuses a value a limit denies, naming the limit and the variable, never the value', async () => {
        // Arrange
        const { journal, permissions } = await limited();

        // Act
        const [, refused] = await permissions.checkCommand('task-1', {
          title: 'npm test',
          env: { CI: '1', HOOK: 'forbidden-hidden-value' },
        });
        const [transcript] = await journal.transcript('task-1');

        // Assert
        expect({ refused, transcript }).toEqual({
          refused: new LimitRefusedFailure('No forbidden', 'HOOK'),
          transcript: [
            expect.objectContaining({
              kind: 'permission',
              title: 'npm test',
              outcome: 'auto-denied',
              rule: 'No forbidden (HOOK)',
            }),
          ],
        });
        expect(JSON.stringify([refused, transcript])).not.toContain('hidden-value');
      });

      it('does not look for the office’s own address in a value', async () => {
        // Arrange
        const { permissions } = await limited();

        // Act
        const [, refused] = await permissions.checkCommand('task-1', {
          title: 'npm test',
          env: { URL: 'http://127.0.0.1:4517/api' },
        });

        // Assert
        expect(refused).toBeUndefined();
      });
    });

    it('knows nothing of an unknown task', async () => {
      // Arrange
      const { permissions } = await working();

      // Act
      const [, refused] = await permissions.commandToStart('gone', START);

      // Assert
      expect(refused).toEqual(new TaskNotFoundFailure('gone'));
    });
  });

  describe('a program started in a terminal, under “Acting as you”', () => {
    const PUSH = {
      command: 'git',
      args: ['push'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: { TOKEN: 'hidden-value' },
    };
    const CARD = { ...REQUEST, title: 'git push' };
    const NAMED = { ...CARD, starts: { command: 'git', args: ['push'] } };

    async function watched(overrides: Partial<Task> = {}) {
      const goneAhead = vi.fn();
      const { journal, permissions } = await desk([aTask({ status: 'working', ...overrides })], {
        goneAhead,
      });
      const listed = () =>
        goneAhead.mock.calls.map(([act]) => [act.kind, act.level, act.title, act.detail]);
      return { journal, permissions, goneAhead, listed };
    }

    /** What the harness's terminal does: asks whether it may start, then says it started. */
    async function start(permissions: PermissionDesk, run: CommandToStart = PUSH) {
      const [level] = await permissions.commandToStart('task-1', run);
      permissions.commandStarted('task-1', run, level!);
    }

    const shown = JSON.stringify(
      { command: 'git', args: ['push'], cwd: '/work/task', environment: ['TOKEN'] },
      null,
      2,
    );

    it('lists it as a request is, without any value of its environment', async () => {
      // Arrange
      const { permissions, goneAhead, listed } = await watched({ runMode: 'yolo' });

      // Act
      await start(permissions);

      // Assert
      expect(listed()).toEqual([['commit', 'go', 'git push', shown]]);
      expect(JSON.stringify(goneAhead.mock.calls)).not.toContain('hidden-value');
    });

    it('lists a program you allowed on its card only once it starts, as allowed by you', async () => {
      // Arrange
      const { journal, permissions, listed } = await watched();
      const starting = permissions.commandToStart('task-1', PUSH);
      await flush();
      permissions.answer('task-1', cardOf(journal), 'allow:terminal-1');
      const [level] = await starting;
      const before = listed();

      // Act
      permissions.commandStarted('task-1', PUSH, level!);

      // Assert
      expect({ before, after: listed() }).toEqual({
        before: [],
        after: [['commit', 'ask', 'git push', shown]],
      });
    });

    it.each([
      ['you allowed it on a card that names it', {}, NAMED],
      ['the dial let its request go', { runMode: 'yolo' as const }, NAMED],
      ['you allowed a card that only shows its line', {}, { ...CARD, title: '`git push`' }],
      [
        'its line is all the card’s text shows',
        { runMode: 'yolo' as const },
        { ...CARD, title: 'Publish', detail: 'git push' },
      ],
    ])('lists it once when %s just before', async (_, overrides, card) => {
      // Arrange
      const { journal, permissions, listed } = await watched(overrides);
      const asked = permissions.ask('task-1', card, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      await asked;

      // Act
      const run = { ...PUSH, env: {} };
      const starting = permissions.commandToStart('task-1', run);
      await flush();
      const again = journal.get('task-1')!.pendingPermission;
      if (again) permissions.answer('task-1', cardOf(journal), again.options[0]!.id);
      const [level] = await starting;
      permissions.commandStarted('task-1', run, level!);

      // Assert
      expect(listed()).toHaveLength(1);
    });

    it.each([
      ['in another folder', { ...PUSH, env: {}, cwd: '/elsewhere' }],
      ['with variables the card never showed', PUSH],
    ])('lists a start %s besides a card that only shows its line', async (_, run) => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });
      await permissions.ask('task-1', CARD, 'none');

      // Act
      await start(permissions, run);

      // Assert
      expect(listed()).toHaveLength(2);
    });

    it('lists a start with variables a card that names the command never showed', async () => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });
      await permissions.ask('task-1', NAMED, 'none');

      // Act
      await start(permissions, PUSH);

      // Assert
      expect(listed()).toHaveLength(2);
    });

    it('lists a second start of the same line, as the request stood for one', async () => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });
      await permissions.ask('task-1', NAMED, 'none');

      // Act
      await start(permissions, { ...PUSH, env: {} });
      await start(permissions, { ...PUSH, env: {} });

      // Assert
      expect(listed()).toHaveLength(2);
    });

    it.each([
      ['another command', { ...PUSH, args: ['push', 'origin'] }],
      ['the same command in another folder', { ...PUSH, cwd: '/elsewhere' }],
    ])('lists %s besides the request', async (_, run) => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });
      await permissions.ask('task-1', NAMED, 'none');

      // Act
      await start(permissions, run);

      // Assert
      expect(listed()).toHaveLength(2);
    });

    it.each([
      ['turn that started after', (desk: PermissionDesk) => desk.turnStarted('task-1')],
      ['turn that ended', (desk: PermissionDesk) => desk.turnEnded('task-1')],
      ['turn that was cancelled', (desk: PermissionDesk) => desk.cancel('task-1')],
    ])('forgets what a request listed in a %s', async (_, over) => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });
      await permissions.ask('task-1', NAMED, 'none');
      over(permissions);
      permissions.turnStarted('task-1');

      // Act
      await start(permissions);

      // Assert
      expect(listed()).toHaveLength(2);
    });

    it('lists nothing for a program that does not act as you', async () => {
      // Arrange
      const { permissions, listed } = await watched({ runMode: 'yolo' });

      // Act
      await start(permissions, { ...PUSH, command: 'npm', args: ['test'] });

      // Assert
      expect(listed()).toEqual([]);
    });
  });

  describe('an answer names its card', () => {
    const OPTIONS = [
      { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { id: 'no', name: 'No', kind: 'reject_once' as const },
    ];
    const first = { id: 'p-1', title: 'npm test', toolKind: 'execute' as const, options: OPTIONS };

    async function working() {
      return desk([aTask({ status: 'working' })]);
    }

    it('gives every card an id of its own, though the agent names two requests alike', async () => {
      // Arrange
      const { journal, permissions } = await working();
      void permissions.ask('task-1', first, 'none');
      await flush();
      const one = cardOf(journal);
      permissions.answer('task-1', one, 'ok');

      // Act
      void permissions.ask('task-1', first, 'none');
      await flush();

      // Assert
      expect(cardOf(journal)).not.toBe(one);
    });

    it.each([
      ['the card already answered, pressed again', 'ok'],
      ['another answer to a card already answered', 'no'],
    ])('leaves the card that follows unanswered for %s', async (_, option) => {
      // Arrange
      const { journal, permissions } = await working();
      const running = permissions.ask('task-1', first, 'none');
      await flush();
      const one = cardOf(journal);
      permissions.answer('task-1', one, 'ok');
      await running;
      // The next card offers other answer ids, or the very same: neither takes a press meant for the first.
      void permissions.ask('task-1', { ...first, id: 'p-2', title: 'npm run lint' }, 'none');
      await flush();

      // Act
      const [, failure] = permissions.answer('task-1', one, option);

      // Assert
      expect({ failure, waiting: journal.get('task-1')!.pendingPermission?.title }).toEqual({
        failure: new NoPendingPermissionFailure('task-1'),
        waiting: 'npm run lint',
      });
    });

    it('gives a card its own id, whatever id the harness sends', async () => {
      // Arrange
      const { journal, permissions } = await working();
      void permissions.ask('task-1', { ...first, id: 'permission-2' }, 'none');
      await flush();
      const one = cardOf(journal);
      permissions.answer('task-1', one, 'ok');

      // Act: the harness names its next request after the card just answered.
      void permissions.ask('task-1', { ...first, id: one, title: 'npm run lint' }, 'none');
      await flush();
      const [, failure] = permissions.answer('task-1', one, 'ok');

      // Assert
      expect({ one, two: cardOf(journal), failure }).toEqual({
        one: 'permission-1',
        two: 'permission-2',
        failure: new NoPendingPermissionFailure('task-1'),
      });
    });

    it('takes no press meant for another card from a harness that offers ids like the office’s', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const odd = [{ id: 'ok#1', name: 'Allow', kind: 'allow_once' as const }];
      void permissions.ask('task-1', { ...first, options: odd }, 'none');
      const queued = permissions.ask('task-1', { ...first, title: 'npm run lint' }, 'none');
      await flush();
      const one = cardOf(journal);
      permissions.answer('task-1', one, 'ok#1');

      // Act
      const [, failure] = permissions.answer('task-1', one, 'ok');
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Assert
      expect({ failure, answer: await queued }).toEqual({
        failure: new NoPendingPermissionFailure('task-1'),
        answer: { outcome: 'selected', optionId: 'ok' },
      });
    });

    it('refuses an answer for a card when nothing waits', async () => {
      // Arrange
      const { permissions } = await working();

      // Act
      const [, failure] = permissions.answer('task-1', 'card-gone', 'ok');

      // Assert
      expect(failure).toEqual(new NoPendingPermissionFailure('task-1'));
    });
  });

  describe('“Always” on a card', () => {
    /** The full text of `REQUEST`, as its harness gives it. */
    const INPUT = { title: 'Run tests', input: { command: 'Run tests' } };
    const START = {
      command: 'npm',
      args: ['test'],
      env: {},
      cwd: '/work/task',
      taskFolder: '/work/task',
    };

    /** A desk whose rules are kept and matched as the office does. */
    async function ruled(rules: Rule[] = [], overrides: Partial<Task> = {}) {
      const added: NewRule[] = [];
      const { journal, permissions } = await desk([aTask({ status: 'working', ...overrides })], {
        limits: {
          broken: async () => undefined,
          allowed: async (_, request, digest) =>
            models.ruleMatching.allowedBy(rules, request, digest),
          add: async (input) => {
            added.push(input);
            const rule = { ...input, id: 'rule-1', builtIn: false, createdAt: TEST_NOW };
            rules.push(rule);
            return Ok(rule);
          },
        },
      });
      const pending = () => journal.get('task-1')!.pendingPermission;
      return { journal, permissions, added, pending };
    }

    /** “Always” on the card of one request, then allows it. */
    async function alwaysOn(
      { journal, permissions }: Awaited<ReturnType<typeof ruled>>,
      request: Parameters<PermissionDesk['ask']>[1] = REQUEST,
      input: ReviewInput = INPUT,
    ) {
      void permissions.ask('task-1', request, input);
      await flush();
      const card = cardOf(journal);
      const [, failure] = await permissions.allowForGood('task-1', card, 'Allow: Run tests');
      permissions.answer('task-1', card, 'ok');
      return failure;
    }

    it.each([
      ['a rule you typed for its title asks again', { kind: 'allow', byTitle: true }, true],
      ['an “Always” rule for that very request does not', { kind: 'exact' }, false],
    ] as const)('lets the command of an allowed request start: %s', async (_, how, asks) => {
      // Arrange
      const request = { ...REQUEST, starts: { command: 'npm', args: ['test'] } };
      const digest = models.exactRequests.ofRequest(REQUEST, INPUT, "floor's folder");
      const rule: Rule = {
        id: 'rule-1',
        title: 'Run tests',
        text: 'Run tests',
        ...how,
        ...(how.kind === 'exact' ? { digest } : {}),
        builtIn: false,
        createdAt: TEST_NOW,
      };
      const { permissions, pending } = await ruled([rule]);
      await permissions.ask('task-1', request, INPUT);

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pending() !== undefined).toBe(asks);
    });

    it.each([
      ['cut on its card', `npm run ${'a'.repeat(CARD_TITLE_MAX)}`],
      ['written out on its card', 'npm run a\u200Bb'],
    ])('allows the very request for good, its title %s', async (_, title) => {
      // Arrange
      const desked = await ruled();
      const request = { ...REQUEST, title };
      const input = { title, input: { command: title } };

      // Act
      const failure = await alwaysOn(desked, request, input);
      const again = await desked.permissions.ask('task-1', request, input);

      // Assert
      expect({ failure, again, card: desked.pending() }).toEqual({
        again: { outcome: 'selected', optionId: 'ok' },
      });
      expect(desked.added).toEqual([
        {
          kind: 'exact',
          title: 'Allow: Run tests',
          text: 'Allow: Run tests',
          digest: expect.stringMatching(/^[0-9a-f]{64}$/),
          floorId: 'floor-1',
        },
      ]);
    });

    it.each([
      ['other text', REQUEST, { ...INPUT, input: { command: 'npm test -- -u' } }],
      ['another case', REQUEST, { ...INPUT, input: { command: 'run TESTS' } }],
      ['another line break', REQUEST, { ...INPUT, input: { command: 'Run\ntests' } }],
      ['another kind', { ...REQUEST, toolKind: 'edit' as const }, INPUT],
      ['another spacing of the title', { ...REQUEST, title: 'Run  tests' }, INPUT],
      ['no full text', REQUEST, undefined],
    ])('asks again for the same title with %s', async (_, request, input) => {
      // Arrange
      const desked = await ruled();
      await alwaysOn(desked);

      // Act
      void desked.permissions.ask('task-1', request, input ?? 'none');
      await flush();

      // Assert
      expect(desked.pending()).toBeDefined();
    });

    /** A rule typed for a title, the very line a terminal is asked to start. */
    const TYPED_LINE: Rule = {
      id: 'typed',
      kind: 'allow',
      byTitle: true,
      title: 'Tests',
      text: 'npm test',
      builtIn: false,
      createdAt: TEST_NOW,
    };

    it.each([
      ['in the task’s own folder', START],
      ['with a variable', { ...START, env: { NODE_OPTIONS: '--require /tmp/x.js' } }],
      ['in another folder', { ...START, cwd: '/elsewhere' }],
    ])('starts no command for a typed rule of its line, %s', async (_, run) => {
      // Arrange
      const desked = await ruled([TYPED_LINE]);

      // Act
      void desked.permissions.commandToStart('task-1', run);
      await flush();

      // Assert
      expect(desked.pending()).toBeDefined();
    });

    it('keeps an “Always” rule of its own where only a typed one covers the title', async () => {
      // Arrange
      const typed: Rule = { ...TYPED_LINE, text: 'Run tests' };
      const desked = await ruled([typed], { runMode: 'manual' });
      desked.permissions.commandToStart('task-1', START).then(() => undefined);
      await flush();
      const card = cardOf(desked.journal);

      // Act
      await desked.permissions.allowForGood('task-1', card, 'Allow: npm test');

      // Assert
      expect(desked.added.map(({ kind }) => kind)).toEqual(['exact']);
    });

    it('asks again for the same request once the task works in a copy of its own', async () => {
      // Arrange
      const rules: Rule[] = [];
      await alwaysOn(await ruled(rules));
      const desked = await ruled(rules, {
        copy: { path: '/work/copy' },
      } as Partial<Task>);

      // Act
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Assert
      expect(desked.pending()).toBeDefined();
    });

    it('asks for a rule from before that only holds a title', async () => {
      // Arrange
      const old: Rule = {
        id: 'old',
        kind: 'allow',
        title: 'Allow: Run tests',
        text: 'Run tests',
        builtIn: false,
        createdAt: TEST_NOW,
      };
      const desked = await ruled([old]);

      // Act
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Assert
      expect(desked.pending()).toMatchObject({ title: 'Run tests', always: true });
    });

    it('asks which, where two one-time allows are offered, whatever rule covers the title', async () => {
      // Arrange
      const typed: Rule = {
        id: 'typed',
        kind: 'allow',
        byTitle: true,
        title: 'Tests',
        text: 'Run tests',
        builtIn: false,
        createdAt: TEST_NOW,
      };
      const desked = await ruled([typed], { runMode: 'yolo' });
      const options = [...REQUEST.options, { ...REQUEST.options[0]!, id: 'all' }];

      // Act
      void desked.permissions.ask('task-1', { ...REQUEST, options }, INPUT);
      await flush();

      // Assert
      expect(desked.pending()?.options.map(({ id }) => id)).toEqual(['ok', 'all']);
      expect(desked.pending()?.always).toBeUndefined();
    });

    it.each([
      ['a plan', { ...REQUEST, toolKind: 'switch_mode' as const }, INPUT],
      ['what depends on a page or a shell', REQUEST, { ...INPUT, onceOnly: true as const }],
      ['a text not read whole', REQUEST, { ...INPUT, unread: true as const }],
      ['a text cut for its length', REQUEST, { ...INPUT, tooLong: true as const }],
      ['a request with no full text', REQUEST, undefined],
    ])('offers none for %s, and refuses one made up', async (_, request, input) => {
      // Arrange
      const desked = await ruled([], { planFirst: true });
      void desked.permissions.ask('task-1', request, input ?? 'none');
      await flush();

      // Act
      const [, failure] = await desked.permissions.allowForGood(
        'task-1',
        cardOf(desked.journal),
        'Allow',
      );

      // Assert
      expect({ failure, always: desked.pending()?.always, added: desked.added }).toEqual({
        failure: new AlwaysNotOfferedFailure('task-1'),
        added: [],
      });
    });

    it('takes no word of the request’s for what “Always” covers', async () => {
      // Arrange
      const desked = await ruled();
      const claimed = { ...REQUEST, always: true as const, digest: 'chosen' };

      // Act
      void desked.permissions.ask('task-1', claimed, 'none');
      await flush();

      // Assert
      expect(desked.pending()?.always).toBeUndefined();
      expect(desked.pending()?.digest).not.toBe('chosen');
    });

    it('lets the terminal start the command a rule just allowed', async () => {
      // Arrange
      const desked = await ruled();
      const request = { ...REQUEST, starts: { command: 'npm', args: ['test'] } };
      await alwaysOn(desked, request);
      desked.permissions.turnStarted('task-1');
      await desked.permissions.ask('task-1', request, INPUT);

      // Act
      const [level] = await desked.permissions.commandToStart('task-1', START);

      // Assert
      expect(level).toBe('ask');
      expect(desked.pending()).toBeUndefined();
    });

    it('covers a terminal’s command in the task’s own folder with no variables', async () => {
      // Arrange
      const desked = await ruled();
      const starting = desked.permissions.commandToStart('task-1', START);
      await flush();
      const offered = desked.pending()?.always;
      const card = cardOf(desked.journal);
      await desked.permissions.allowForGood('task-1', card, 'Allow: npm test');
      desked.permissions.answer('task-1', card, 'allow:terminal-1');
      await starting;

      // Act
      const [, again] = await desked.permissions.commandToStart('task-1', START);
      void desked.permissions.commandToStart('task-1', { ...START, args: ['run', 'build'] });
      await flush();

      // Assert
      expect({ offered, again, next: desked.pending()?.title }).toEqual({
        offered: true,
        next: 'npm run build',
      });
      expect(desked.added).toMatchObject([{ kind: 'exact', floorId: 'floor-1' }]);
    });

    it.each([
      ['another folder', { ...START, cwd: '/elsewhere' }],
      ['variables', { ...START, env: { CI: '1' } }],
    ])(
      'offers no “Always” for a terminal’s command with %s, and refuses one made up',
      async (_, run) => {
        // Arrange
        const desked = await ruled();
        void desked.permissions.commandToStart('task-1', run);
        await flush();

        // Act
        const [, failure] = await desked.permissions.allowForGood(
          'task-1',
          cardOf(desked.journal),
          'Allow',
        );

        // Assert
        expect({ failure, always: desked.pending()?.always, added: desked.added }).toEqual({
          failure: new AlwaysNotOfferedFailure('task-1'),
          added: [],
        });
      },
    );

    it('gives two cards the same digest only when the office holds the same', async () => {
      // Arrange
      const desked = await ruled();
      const digests: (string | undefined)[] = [];

      // Act
      for (const title of ['Run \u202E', 'Run \\u202e', 'Run \u202E']) {
        void desked.permissions.ask('task-1', { ...REQUEST, title }, INPUT);
        await flush();
        digests.push(desked.pending()?.digest);
        desked.permissions.answer('task-1', cardOf(desked.journal), 'ok');
      }

      // Assert
      expect(digests[2]).toBe(digests[0]);
      expect(digests[1]).not.toBe(digests[0]);
    });

    it('saves one rule for the same request asked on two cards', async () => {
      // Arrange
      const desked = await ruled();
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      for (const _ of [1, 2]) {
        const card = cardOf(desked.journal);
        await desked.permissions.allowForGood('task-1', card, 'Allow: Run tests');
        desked.permissions.answer('task-1', card, 'ok');
      }

      // Assert
      expect(desked.added).toHaveLength(1);
    });

    it.each([
      ['a card that is gone', REQUEST, 'permission-0'],
      ['a question', { ...REQUEST, question: true as const }, 'permission-1'],
      ['a task with no card', undefined, 'permission-1'],
    ])('saves no rule for %s', async (_, request, card) => {
      // Arrange
      const { permissions, added } = await ruled();
      if (request) void permissions.ask('task-1', request, INPUT);
      await flush();

      // Act
      const [, failure] = await permissions.allowForGood('task-1', card, 'Allow');

      // Assert
      expect({ failure, added }).toEqual({
        failure: new NoPendingPermissionFailure('task-1'),
        added: [],
      });
    });

    it('says why a rule could not be saved', async () => {
      // Arrange
      const refused = new InvalidRuleFailure('Too long.');
      const { journal, permissions } = await desk([aTask({ status: 'working' })], {
        limits: {
          broken: async () => undefined,
          allowed: async () => undefined,
          add: async () => Fail(refused),
        },
      });
      void permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      const [, failure] = await permissions.allowForGood('task-1', cardOf(journal), 'Allow');

      // Assert
      expect(failure).toEqual(refused);
    });
  });

  describe('a terminal’s variable names', () => {
    it.each([
      ['empty', ''],
      ['longer than a name may be', 'N'.repeat(VARIABLE_NAME_MAX + 1)],
      ['holding an equals sign', 'HIDDEN=NAME'],
      ['holding a control character', 'HIDDEN\nNAME'],
      ['holding a nul', 'HIDDEN\u0000NAME'],
    ])(
      'starts nothing for a name %s, before the limits are read, and repeats it nowhere',
      async (_, name) => {
        // Arrange
        const broken = vi.fn(async () => undefined);
        const brokenByValue = vi.fn(() => undefined);
        const { journal, permissions } = await desk([aTask({ status: 'working' })], {
          limits: { broken, brokenByValue, allowed: async () => undefined },
        });

        // Act
        const [, refused] = await permissions.checkCommand('task-1', {
          title: 'npm test',
          env: { CI: '1', [name]: 'value' },
        });
        const [transcript] = await journal.transcript('task-1');

        // Assert
        expect({ refused, transcript, read: broken.mock.calls.length }).toEqual({
          refused: new VariableNameRefusedFailure(),
          transcript: [
            expect.objectContaining({
              title: 'npm test',
              outcome: 'auto-denied',
              rule: VARIABLE_NAME_REFUSAL,
            }),
          ],
          read: 0,
        });
        expect(brokenByValue).not.toHaveBeenCalled();
        const told = JSON.stringify([refused, refused!.toString(), transcript]);
        expect(told).not.toContain('HIDDEN');
        expect(told).not.toContain('NNNN');
      },
    );

    it('takes a name as long as a name may be', async () => {
      // Arrange
      const { permissions } = await desk([aTask({ status: 'working' })]);

      // Act
      const [, refused] = await permissions.checkCommand('task-1', {
        title: 'npm test',
        env: { ['N'.repeat(VARIABLE_NAME_MAX)]: 'value' },
      });

      // Assert
      expect(refused).toBeUndefined();
    });
  });

  describe('one card at a time', () => {
    const START = {
      command: 'npm',
      args: ['test'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: {},
    };
    const QUESTION = {
      id: 'q',
      title: 'Which rounding?',
      question: true as const,
      options: [{ id: 'ok', name: 'Per line', kind: 'allow_once' as const }],
    };
    const NAMED = { ...REQUEST, starts: { command: 'npm', args: ['test'] } };

    const working = (overrides: Partial<Task> = {}, given: Parameters<typeof deskOf>[2] = {}) =>
      desk([aTask({ status: 'working', ...overrides })], given);
    const pendingOf = (journal: TaskJournal) => journal.get('task-1')!.pendingPermission;

    it('asks the director about a question that waited its turn, when it is shown', async () => {
      // Arrange
      const director = vi.fn(async (): Promise<MidTurnDecision> => ({ kind: 'user' }));
      const { journal, permissions } = await working({}, { answerMidTurn: director });
      void permissions.ask('task-1', QUESTION, 'none');
      void permissions.ask('task-1', { ...QUESTION, title: 'Which currency?' }, 'none');
      await flush();
      const before = director.mock.calls.length;

      // Act
      permissions.answer('task-1', cardOf(journal), 'ok');
      await flush();

      // Assert
      expect({
        before,
        asked: director.mock.calls.map((call) => (call as unknown[])[1]),
      }).toEqual({
        before: 1,
        asked: [
          expect.objectContaining({ title: 'Which rounding?' }),
          expect.objectContaining({ title: 'Which currency?' }),
        ],
      });
    });

    it('shows three queued starts in order, each with its own answers', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const starting = ['one', 'two', 'three'].map((script) =>
        permissions.commandToStart('task-1', { ...START, args: ['run', script] }),
      );
      await flush();
      const shown: unknown[] = [];

      // Act
      for (const answer of ['allow:terminal-1', 'reject:terminal-2', 'allow:terminal-3']) {
        const card = pendingOf(journal)!;
        shown.push([card.title, card.options.map(({ id }) => id)]);
        permissions.answer('task-1', card.id, answer);
      }
      const results = (await Promise.all(starting)).map(([level, refused]) => level ?? refused);

      // Assert
      expect({ shown, results }).toEqual({
        shown: [
          ['npm run one', ['allow:terminal-1', 'reject:terminal-1']],
          ['npm run two', ['allow:terminal-2', 'reject:terminal-2']],
          ['npm run three', ['allow:terminal-3', 'reject:terminal-3']],
        ],
        results: ['ask', new CommandNotAllowedFailure('denied'), 'ask'],
      });
    });

    it('gives two equal starts at once one pass and one card', async () => {
      // Arrange
      const { journal, permissions } = await working();
      void permissions.ask('task-1', NAMED, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Act
      let passed = 0;
      for (const starting of [1, 2].map(() => permissions.commandToStart('task-1', START)))
        void starting.then(() => (passed += 1));
      await flush();

      // Assert
      expect({ passed, card: pendingOf(journal)?.options[0]?.id }).toEqual({
        passed: 1,
        card: 'allow:terminal-1',
      });
    });

    it.each([
      ['a question', { ...NAMED, question: true as const }],
      ['a request that is not to run a command', { ...NAMED, toolKind: 'edit' as const }],
    ])('gives no pass for %s that names a command', async (_, request) => {
      // Arrange
      const { journal, permissions } = await working();
      const asked = permissions.ask('task-1', request, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');
      await asked;

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pendingOf(journal)?.options[0]?.id).toBe('allow:terminal-1');
    });

    it.each([
      ['a request', REQUEST],
      ['a question', QUESTION],
    ])('shows no card for %s after a stop', async (_, request) => {
      // Arrange
      const { journal, permissions } = await working();
      permissions.cancel('task-1');

      // Act
      let decision: unknown;
      void permissions.ask('task-1', request, 'none').then((value) => (decision = value));
      await flush();

      // Assert
      expect({ decision, card: pendingOf(journal) }).toEqual({
        decision: { outcome: 'cancelled' },
      });
    });

    it('shows no card for a request stopped while the rules were read', async () => {
      // Arrange
      let stop: () => void = () => undefined;
      const { journal, permissions } = await working(
        {},
        {
          limits: {
            broken: async () => undefined,
            allowed: async () => {
              stop();
              return undefined;
            },
          },
        },
      );
      stop = () => permissions.cancel('task-1');

      // Act
      let decision: unknown;
      void permissions.ask('task-1', REQUEST, 'none').then((value) => (decision = value));
      await flush();

      // Assert
      expect({ decision, card: pendingOf(journal) }).toEqual({
        decision: { outcome: 'cancelled' },
      });
    });

    it('still asks about folder access after a stop, as a restarted task does before its turn', async () => {
      // Arrange
      const { journal, permissions } = await desk([aTask({ status: 'starting' })]);
      permissions.cancel('task-1');

      // Act
      void permissions.ask(
        'task-1',
        {
          ...QUESTION,
          access: { folder: '/work', paths: [], more: 0, system: 'linux' },
        },
        'none',
      );
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe('Which rounding?');
    });

    it('takes only so many cards in line, refusing the next request and start', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const options = [...REQUEST.options, { id: 'no', name: 'No', kind: 'reject_once' as const }];
      for (let card = 0; card <= MAX_QUEUED_CARDS; card += 1)
        void permissions.ask('task-1', { ...REQUEST, options }, 'none');
      await flush();

      // Act
      let decision: unknown;
      let started: unknown;
      void permissions
        .ask('task-1', { ...REQUEST, title: 'One too many', options }, 'none')
        .then((value) => (decision = value));
      await flush();
      void permissions.commandToStart('task-1', START).then((value) => (started = value[1]));
      await flush();
      const [transcript] = await journal.transcript('task-1');

      // Assert
      expect({ decision, started, transcript }).toEqual({
        decision: { outcome: 'selected', optionId: 'no', unasked: QUEUE_FULL_TOLD },
        started: new CommandNotAllowedFailure('crowded'),
        transcript: [
          expect.objectContaining({
            title: 'One too many',
            outcome: 'auto-denied',
            rule: QUEUE_FULL_REFUSAL,
          }),
          expect.objectContaining({ title: 'npm test', outcome: 'auto-denied' }),
        ],
      });
    });

    it('notes a long title refused from a full line cut, with how much was left off', async () => {
      // Arrange
      const { journal, permissions } = await working();
      for (let card = 0; card <= MAX_QUEUED_CARDS; card += 1)
        void permissions.ask('task-1', REQUEST, 'none');
      await flush();
      const title = 'a'.repeat(CARD_TITLE_MAX + 4);

      // Act
      void permissions.ask('task-1', { ...REQUEST, title }, 'none');
      await flush();
      const [transcript] = await journal.transcript('task-1');

      // Assert
      expect(transcript).toEqual([
        expect.objectContaining({ title: title.slice(0, CARD_TITLE_MAX), titleCut: 4 }),
      ]);
    });

    it('declines a question that finds the line full', async () => {
      // Arrange
      const { permissions } = await working();
      for (let card = 0; card <= MAX_QUEUED_CARDS; card += 1)
        void permissions.ask('task-1', REQUEST, 'none');
      await flush();

      // Act
      let decision: unknown;
      void permissions
        .ask(
          'task-1',
          {
            ...QUESTION,
            options: [{ id: 'decline', name: 'Decline', kind: 'reject_once' as const }],
          },
          'none',
        )
        .then((value) => (decision = value));
      await flush();

      // Assert
      expect(decision).toEqual({ outcome: 'selected', optionId: 'decline' });
    });

    it('counts the line of each task apart', async () => {
      // Arrange
      const { journal, permissions } = await desk([
        aTask({ status: 'working' }),
        aTask({ id: 'task-2', status: 'working' }),
      ]);
      for (let card = 0; card <= MAX_QUEUED_CARDS; card += 1)
        void permissions.ask('task-1', REQUEST, 'none');

      // Act
      void permissions.ask('task-2', REQUEST, 'none');
      await flush();

      // Assert
      expect(journal.get('task-2')!.pendingPermission?.title).toBe('Run tests');
    });

    it('cuts a long title on its card and says so, keeping the whole of it in the card’s text', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const title = `echo ${'a'.repeat(CARD_TITLE_MAX)}`;

      // Act
      void permissions.ask('task-1', { ...REQUEST, title, detail: 'why' }, 'none');
      await flush();

      // Assert
      expect(pendingOf(journal)).toEqual(
        expect.objectContaining({
          title: title.slice(0, CARD_TITLE_MAX),
          titleCut: 5,
          detail: `${title}\n\nwhy`,
        }),
      );
    });

    it('lists a long line once, though its card showed it cut', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const { journal, permissions } = await working({}, { goneAhead });
      const long = 'a'.repeat(CARD_TITLE_MAX);
      const run = { ...START, command: 'git', args: ['push', long] };
      void permissions.ask('task-1', { ...REQUEST, title: `git push ${long}` }, 'none');
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Act
      const starting = permissions.commandToStart('task-1', run);
      await flush();
      permissions.answer('task-1', cardOf(journal), 'allow:terminal-1');
      const [level] = await starting;
      permissions.commandStarted('task-1', run, level!);

      // Assert
      expect(goneAhead).toHaveBeenCalledTimes(1);
    });

    it('asks for a push given in parts, and tells and lists it as a commit', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const levels = { ...PRESET_LEVELS.autopilot, commit: 'ask' as const, run: 'go' as const };
      const { journal, permissions } = await working({ levels }, { goneAhead });

      // Act
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          title: 'Run command',
          commandParts: [['git', 'push']],
        },
        'none',
      );
      await flush();
      const card = pendingOf(journal);
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Assert
      expect([card?.title, goneAhead.mock.calls[0]?.[0].kind, card]).toEqual([
        'Run command',
        'commit',
        expect.not.objectContaining({ commandParts: expect.anything() }),
      ]);
    });

    it('asks for a push a terminal starts in parts, and tells it as a commit', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const levels = { ...PRESET_LEVELS.autopilot, commit: 'ask' as const, run: 'go' as const };
      const { journal, permissions } = await working({ levels }, { goneAhead });
      const run = { ...START, command: 'git', args: ['push'] };

      // Act
      const starting = permissions.commandToStart('task-1', run);
      await flush();
      permissions.answer('task-1', cardOf(journal), 'allow:terminal-1');
      const [level] = await starting;
      permissions.commandStarted('task-1', run, level!);

      // Assert
      expect([level, goneAhead.mock.calls[0]?.[0].kind]).toEqual(['ask', 'commit']);
    });

    it('asks for a push a terminal starts in a folder with a space in its name', async () => {
      // Arrange
      const levels = { ...PRESET_LEVELS.autopilot, commit: 'ask' as const, run: 'go' as const };
      const { journal, permissions } = await working({ levels });

      // Act
      void permissions.commandToStart('task-1', {
        ...START,
        command: 'git',
        args: ['-C', '/my dir', 'push'],
      });
      await flush();

      // Assert
      expect(pendingOf(journal)).toBeDefined();
    });

    it('asks for a terminal start by the line a Windows shell would run', async () => {
      // Arrange
      const levels = { ...PRESET_LEVELS.autopilot, commit: 'ask' as const, run: 'go' as const };
      const { journal, permissions } = await working({ levels });

      // Act
      void permissions.commandToStart('task-1', {
        ...START,
        command: 'g^it',
        args: ['push'],
        caretless: ['git push'],
      });
      await flush();

      // Assert
      expect(pendingOf(journal)).toBeDefined();
    });

    it('shows long variable names whole, so two that differ at the end are told apart', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const names = ['a', 'b'].map((end) => `${'N'.repeat(VARIABLE_NAME_MAX - 1)}${end}`);

      // Act
      void permissions.commandToStart('task-1', {
        ...START,
        env: Object.fromEntries(names.map((name) => [name, '1'])),
      });
      await flush();

      // Assert
      expect(JSON.parse(pendingOf(journal)!.detail!).environment).toEqual(names);
    });

    it.each([
      [
        'control characters',
        'a\u0000b\u001Bc\u007Fd\u0085e\rf',
        'a\\u0000b\\u001bc\\u007fd\\u0085e\\u000df',
      ],
      [
        'characters that show as nothing',
        'a\u200Bb\u00ADc\uFEFFd\u2060e',
        'a\\u200bb\\u00adc\\ufeffd\\u2060e',
      ],
      ['line and paragraph separators', 'a\u2028b\u2029c', 'a\\u2028b\\u2029c'],
      ['a tag character', 'a\u{E0041}b', 'a\\u{e0041}b'],
      [
        'a joiner that joins nothing',
        'r\u200Dm \u200C-rf \u2764\u200D',
        'r\\u200dm \\u200c-rf \u2764\\u200d',
      ],
      ['a variation selector after no emoji', 'rm 1\uFE0F', 'rm 1\\ufe0f'],
    ])('writes out %s on a card', async (_, title, shown) => {
      // Arrange
      const { journal, permissions } = await working();

      // Act
      void permissions.ask('task-1', { ...REQUEST, title }, 'none');
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe(shown);
    });

    it.each([
      ['new lines and tabs', 'one\n\ttwo\r\nthree'],
      ['accented words', 'ação café São João'],
      [
        'joined emoji',
        '\u{1F469}\u{1F3FD}\u200D\u{1F4BB} \u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u{1F3F3}\uFE0F\u200D\u{1F308}',
      ],
      [
        'emoji with a selector, a key cap and a flag',
        '\u2764\uFE0F 1\uFE0F\u20E3 \u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
      ],
      ['words that need a joiner, in Persian and Sinhala', 'می\u200Cروم ක්\u200Dර'],
    ])('keeps %s as they are on a card', async (_, detail) => {
      // Arrange
      const { journal, permissions } = await working();

      // Act
      void permissions.ask('task-1', { ...REQUEST, detail }, 'none');
      await flush();

      // Assert
      expect(pendingOf(journal)?.detail).toBe(detail);
    });

    it('cuts and writes out what it lists as done under your name, and says it was cut', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const { permissions } = await working({ runMode: 'yolo' }, { goneAhead });
      const title = `git push \u202E${'a'.repeat(CARD_TITLE_MAX)}`;
      const detail = `\u200B${'d'.repeat(ACTED_DETAIL_MAX)}`;
      const kept = ACTED_DETAIL_MAX - title.length - 3;

      // Act
      await permissions.ask('task-1', { ...REQUEST, title, detail }, 'none');

      // Assert
      expect(goneAhead).toHaveBeenCalledWith(
        expect.objectContaining({
          title: `git push \\u202e${'a'.repeat(CARD_TITLE_MAX - 10)}`,
          titleCut: 10,
          detail: `git push \\u202e${'a'.repeat(CARD_TITLE_MAX)}\n\n\\u200b${'d'.repeat(kept)}`,
          detailCut: ACTED_DETAIL_MAX - kept,
        }),
      );
    });

    it.each([
      ['a request', undefined, (title: string) => `${title}\n\nwhy`],
      ['a request with no text', '', (title: string) => title],
    ])('keeps the whole of a title it cut in the text listed for %s', async (_, detail, kept) => {
      // Arrange
      const goneAhead = vi.fn();
      const { permissions } = await working({ runMode: 'yolo' }, { goneAhead });
      const title = `git push ${'a'.repeat(CARD_TITLE_MAX)} --mirror`;

      // Act
      await permissions.ask('task-1', { ...REQUEST, title, detail: detail ?? 'why' }, 'none');

      // Assert
      expect(goneAhead).toHaveBeenCalledWith(expect.objectContaining({ detail: kept(title) }));
    });

    it.each([
      ['allowed by you', 'ok', 'allowed'],
      ['refused by you', 'no', 'denied'],
      ['withdrawn', undefined, 'cancelled'],
    ])('cuts and writes out the journal’s title of a request %s', async (_, answer, outcome) => {
      // Arrange
      const { journal, permissions } = await working();
      const title = `a\u200B${'b'.repeat(CARD_TITLE_MAX)}`;
      const options = [...REQUEST.options, { id: 'no', name: 'No', kind: 'reject_once' as const }];
      void permissions.ask('task-1', { ...REQUEST, title, options }, 'none');
      await flush();

      // Act
      if (answer) permissions.answer('task-1', cardOf(journal), answer);
      else permissions.turnEnded('task-1');
      const [transcript] = await journal.transcript('task-1');

      // Assert
      expect(transcript).toEqual([
        expect.objectContaining({
          outcome,
          title: `a\\u200b${'b'.repeat(CARD_TITLE_MAX - 2)}`,
          titleCut: 2,
        }),
      ]);
    });

    it('writes out the variable name a limit is refused for', async () => {
      // Arrange
      const { journal, permissions } = await working(
        {},
        {
          limits: {
            broken: async () => undefined,
            brokenByValue: () => ({ title: 'No keys' }),
            allowed: async () => undefined,
          },
        },
      );

      // Act
      await permissions.checkCommand('task-1', { title: 'a\u202Eb', env: { 'K\u200BEY': 'v' } });
      const [transcript] = await journal.transcript('task-1');

      // Assert
      expect(transcript).toEqual([
        expect.objectContaining({ title: 'a\\u202eb', rule: 'No keys (K\\u200bEY)' }),
      ]);
    });

    it('writes out the characters that turn text around, in a card’s title and text', async () => {
      // Arrange
      const { journal, permissions } = await working();

      // Act
      void permissions.ask(
        'task-1',
        {
          ...REQUEST,
          title: 'a\u202Eb\u2066c\u200F',
          detail: 'd\u061Ce\u2069',
        },
        'none',
      );
      await flush();

      // Assert
      expect(pendingOf(journal)).toEqual(
        expect.objectContaining({
          title: 'a\\u202eb\\u2066c\\u200f',
          detail: 'd\\u061ce\\u2069',
        }),
      );
    });

    it('does not cut a question, which is read whole', async () => {
      // Arrange
      const { journal, permissions } = await working();
      const title = 'Which? '.repeat(CARD_TITLE_MAX);

      // Act
      void permissions.ask('task-1', { ...QUESTION, title }, 'none');
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe(title);
    });

    it.each([
      [
        'held to careful mode',
        {
          repeat: {
            instruction: 'Watch',
            everySeconds: 600,
            paused: false,
            runs: 0,
            quietRuns: 0,
            onEvent: { sourceId: 's1', types: ['issue.opened'] },
          },
        },
      ],
      ['set to a mode that asks', { runMode: 'manual' as const }],
    ])('asks before a start in a task %s while the rules were read', async (_, change) => {
      // Arrange
      let changing: () => void = () => undefined;
      const { journal, permissions } = await working(
        { runMode: 'yolo' },
        {
          limits: {
            broken: async () => undefined,
            allowed: async () => {
              changing();
              return undefined;
            },
          },
        },
      );
      changing = () => journal.save({ ...journal.get('task-1')!, ...change });

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect(pendingOf(journal)?.title).toBe('npm test');
    });
  });

  describe('a task that is gone', () => {
    const START = {
      command: 'npm',
      args: ['test'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: {},
    };

    /** A desk whose task is deleted while its rules are read. */
    async function deleting() {
      let remove: () => void = () => undefined;
      const goneAhead = vi.fn();
      const { journal, permissions } = await desk([aTask({ status: 'working' })], {
        goneAhead,
        limits: {
          broken: async () => undefined,
          allowed: async () => {
            remove();
            return undefined;
          },
        },
      });
      remove = () => journal.remove('task-1');
      return { permissions, goneAhead };
    }

    it('starts nothing for a task deleted while the rules were read', async () => {
      // Arrange
      const { permissions } = await deleting();

      // Act
      const [, refused] = await permissions.commandToStart('task-1', START);

      // Assert
      expect(refused).toEqual(new TaskNotFoundFailure('task-1'));
    });

    it('cancels a request whose task was deleted while the rules were read', async () => {
      // Arrange
      const { permissions } = await deleting();

      // Act
      const decision = await permissions.ask('task-1', REQUEST, 'none');

      // Assert
      expect(decision).toEqual({ outcome: 'cancelled' });
    });

    it('tells nothing of a program started for it', async () => {
      // Arrange
      const { permissions, goneAhead } = await deleting();

      // Act
      permissions.commandStarted('gone', { ...START, command: 'git', args: ['push'] }, 'tell');

      // Assert
      expect(goneAhead).not.toHaveBeenCalled();
    });
  });

  describe('what one turn or one kind of request leaves behind', () => {
    const RUN = {
      command: 'npm',
      args: ['test'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: {},
    };

    it('lists a start that only a request to read named, as it never stood for one', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const levels = { ...PRESET_LEVELS.careful, read: 'tell', run: 'tell' } as const;
      const { permissions } = await desk([aTask({ status: 'working', levels })], { goneAhead });
      await permissions.ask('task-1', { ...REQUEST, title: 'npm test', toolKind: 'read' }, 'none');

      // Act
      permissions.commandStarted('task-1', RUN, 'tell');

      // Assert
      expect(goneAhead.mock.calls.map(([act]) => act.kind)).toEqual(['read', 'run']);
    });

    it('asks again in a new turn for a command allowed in the one before', async () => {
      // Arrange
      const { journal, permissions } = await desk([aTask({ status: 'working' })]);
      void permissions.ask(
        'task-1',
        { ...REQUEST, starts: { command: 'npm', args: ['test'] } },
        'none',
      );
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Act
      permissions.turnStarted('task-1');
      void permissions.commandToStart('task-1', RUN);
      await flush();

      // Assert
      expect(journal.get('task-1')!.pendingPermission?.title).toBe('npm test');
    });

    it('lists a start again in a new turn, though a request stood for it in the one before', async () => {
      // Arrange
      const goneAhead = vi.fn();
      const levels = { ...PRESET_LEVELS.careful, run: 'tell' } as const;
      const { permissions } = await desk([aTask({ status: 'working', levels })], { goneAhead });
      await permissions.ask('task-1', { ...REQUEST, title: 'npm test' }, 'none');

      // Act
      permissions.turnStarted('task-1');
      permissions.commandStarted('task-1', RUN, 'tell');

      // Assert
      expect(goneAhead).toHaveBeenCalledTimes(2);
    });
  });

  describe('a program started in a terminal, in a task that is told', () => {
    const RUN = {
      command: 'npm',
      args: ['test'],
      cwd: '/work/task',
      taskFolder: '/work/task',
      env: {},
    };
    const told = { levels: { ...PRESET_LEVELS.careful, run: 'tell', commit: 'tell' } as const };

    async function watched() {
      const goneAhead = vi.fn();
      const { permissions } = await desk([aTask({ status: 'working', ...told })], { goneAhead });
      const listed = () => goneAhead.mock.calls.map(([act]) => [act.kind, act.level, act.title]);
      const start = async (run: CommandToStart) => {
        const [level] = await permissions.commandToStart('task-1', run);
        permissions.commandStarted('task-1', run, level!);
      };
      return { permissions, listed, start };
    }

    it('tells that it went ahead', async () => {
      // Arrange
      const { listed, start } = await watched();

      // Act
      await start(RUN);

      // Assert
      expect(listed()).toEqual([['run', 'tell', 'npm test']]);
    });

    it('lists a push that a request was told of only as a command to run', async () => {
      // Arrange
      const { permissions, listed, start } = await watched();
      // The harness's card holds the command in its parts, which reads as any command.
      await permissions.ask(
        'task-1',
        {
          ...REQUEST,
          title: 'Publish',
          starts: { command: 'git', args: ['push'] },
        },
        'none',
      );

      // Act
      await start({ ...RUN, command: 'git', args: ['push'] });

      // Assert
      expect(listed()).toEqual([
        ['run', 'tell', 'Publish'],
        ['commit', 'tell', 'git push'],
      ]);
    });

    it.each([
      ['a program that does not act as you', RUN, 'run'],
      ['a program that acts as you', { ...RUN, command: 'git', args: ['push'] }, 'commit'],
    ])('tells once of %s that a request was just told for', async (_, run, kind) => {
      // Arrange
      const { permissions, listed, start } = await watched();
      const title = [run.command, ...run.args].join(' ');
      await permissions.ask(
        'task-1',
        {
          ...REQUEST,
          title,
          starts: { command: run.command, args: run.args },
        },
        'none',
      );

      // Act
      await start(run);

      // Assert
      expect(listed()).toEqual([[kind, 'tell', title]]);
    });
  });
});

/** A standing rule of any floor, as the office keeps one. */
function aRule(overrides: Partial<Rule>): Rule {
  return {
    id: 'rule-1',
    title: 'Run tests',
    text: 'Run tests',
    kind: 'limit',
    builtIn: false,
    createdAt: TEST_NOW,
    ...overrides,
  };
}

describe('PermissionDesk, a request its call’s earlier reports filled in', () => {
  const BARE = {
    id: 'p1',
    title: 'git commit -m x',
    options: REQUEST.options,
    asAsked: { title: 'SENTINEL-AS-ASKED' },
    reportedKind: 'execute' as const,
  };
  const REFUSABLE = [
    ...REQUEST.options,
    { id: 'no', name: 'Reject', kind: 'reject_once' as const },
  ];

  /** A desk that keeps what it stores, tells and was asked about. */
  async function watched(overrides: Partial<Task> = {}, given: Parameters<typeof deskOf>[2] = {}) {
    const goneAhead = vi.fn();
    const desked = await desk([aTask({ status: 'working', ...overrides })], {
      goneAhead,
      ...given,
    });
    const pending = () => desked.journal.get('task-1')!.pendingPermission;
    return { ...desked, goneAhead, pending };
  }

  it('asks by the stricter reading of its dial', async () => {
    // Arrange
    const levels = { ...PRESET_LEVELS.autopilot, commit: 'ask' as const };
    const { permissions, pending } = await watched({ levels });

    // Act
    void permissions.ask('task-1', BARE, 'none');
    await flush();

    // Assert
    expect(pending()?.title).toBe(BARE.title);
  });

  it.each([
    ['on its card', { levels: { ...PRESET_LEVELS.autopilot, run: 'ask' as const } }],
    ['gone ahead and told', { levels: { ...PRESET_LEVELS.autopilot, run: 'tell' as const } }],
  ])('keeps its own words and reported kind out of all it stores and tells, %s', async (_, how) => {
    // Arrange
    const { journal, permissions, goneAhead } = await watched(how);

    // Act
    void permissions.ask('task-1', BARE, 'none');
    await flush();
    const [transcript] = await journal.transcript('task-1');

    // Assert
    const kept = JSON.stringify([journal.get('task-1'), transcript, goneAhead.mock.calls]);
    expect(kept).not.toMatch(/SENTINEL-AS-ASKED|asAsked|reportedKind/);
  });

  it('stops an edit of a limited path asked by its id alone', async () => {
    // Arrange
    const limit = aRule({ limitOn: 'path', text: '.env' });
    const { permissions } = await watched(
      { runMode: 'yolo' },
      {
        limits: {
          broken: async (_, request) => models.ruleMatching.brokenLimit([limit], request, '/work'),
          allowed: async () => undefined,
        },
      },
    );

    // Act
    const decision = await permissions.ask(
      'task-1',
      {
        id: 'p1',
        title: 'Permission requested',
        reportedKind: 'edit',
        paths: ['/work/.env'],
        options: REFUSABLE,
      },
      'none',
    );

    // Assert
    expect(decision).toEqual({ outcome: 'selected', optionId: 'no', limit: limit.title });
  });

  it('holds a path limit for a request of no particular kind that says what it writes', async () => {
    // Arrange
    const limit = aRule({ limitOn: 'path', text: '.env' });
    const { permissions } = await watched(
      { runMode: 'yolo' },
      {
        limits: {
          broken: async (_, request) => models.ruleMatching.brokenLimit([limit], request, '/work'),
          allowed: async () => undefined,
        },
      },
    );

    // Act
    const decision = await permissions.ask(
      'task-1',
      {
        id: 'p1',
        title: 'Permission requested',
        toolKind: 'other',
        paths: ['/work/.env'],
        options: REFUSABLE,
      },
      { title: 'Write', input: { path: '/work/.env', content: 'KEY=1' } },
    );

    // Assert
    expect(decision).toEqual({ outcome: 'selected', optionId: 'no', limit: limit.title });
  });

  it.each([
    ['may not write', { mayWrite: false }, 'edit' as const],
    ['may not run', { mayRun: false }, 'execute' as const],
  ])('holds “%s” for a request that only reports its kind', async (_, ability, reportedKind) => {
    // Arrange
    const agentTypes = new InMemoryRepository<AgentType>([anAgentType(ability)]);
    const { permissions } = await watched({ runMode: 'yolo' }, { agentTypes });

    // Act
    const decision = await permissions.ask(
      'task-1',
      {
        id: 'p1',
        title: 'Permission requested',
        reportedKind,
        options: REFUSABLE,
      },
      'none',
    );

    // Assert
    expect(decision).toEqual({ outcome: 'selected', optionId: 'no' });
  });

  it('keeps on what went ahead as you that part of it was not read', async () => {
    // Arrange
    const { journal, permissions, goneAhead } = await watched({ runMode: 'yolo' });
    void permissions.ask(
      'task-1',
      {
        ...REQUEST,
        title: 'git push',
        toolKind: 'execute',
        partlyUnread: true,
      },
      'none',
    );
    await flush();

    // Act
    permissions.answer('task-1', cardOf(journal), 'ok');

    // Assert
    expect(goneAhead.mock.calls.map(([action]) => action.partlyUnread)).toEqual([true]);
  });

  describe('that a typed rule of its title does not cover', () => {
    const TYPED = aRule({ kind: 'allow', byTitle: true, title: 'Publish', text: 'Publish' });
    const ASKED_OTHERWISE = {
      ...REQUEST,
      title: 'Publish',
      asAsked: { title: 'Permission requested' },
    };
    const typed = {
      broken: async () => undefined,
      allowed: async (...[_task, request, digest]: Parameters<LimitKeeper['allowed']>) =>
        models.ruleMatching.allowedBy([TYPED], request, digest),
    };

    it('says on its card that the agent asked under another title', async () => {
      // Arrange
      const { permissions, pending } = await watched({}, { limits: typed });

      // Act
      void permissions.ask('task-1', ASKED_OTHERWISE, 'none');
      await flush();

      // Assert
      expect(pending()?.otherTitle).toBe(true);
    });

    it.each([
      ['no rule has the title on the card', {}, { ...ASKED_OTHERWISE, title: 'Deploy' }],
      ['the title it asked with is the one shown', {}, { ...REQUEST, title: 'Deploy' }],
      ['part of it was not read', {}, { ...ASKED_OTHERWISE, partlyUnread: true as const }],
      [
        'a rule would not answer it, with two ways to allow it once',
        {},
        {
          ...ASKED_OTHERWISE,
          options: [...REQUEST.options, { id: 'ok2', name: 'Always', kind: 'allow_once' as const }],
        },
      ],
    ])('says nothing of it where %s', async (_, how, request) => {
      // Arrange
      const { permissions, pending } = await watched(how, { limits: typed });

      // Act
      void permissions.ask('task-1', request, 'none');
      await flush();

      // Assert
      expect([pending()?.title, pending()?.otherTitle]).toEqual([request.title, undefined]);
    });
  });

  describe('part of which was not read', () => {
    const UNREAD = { ...REQUEST, partlyUnread: true as const };
    const INPUT = { title: 'Run tests', input: { command: 'Run tests' } };

    it.each([
      ['an open dial', { runMode: 'yolo' as const }, []],
      ['a typed rule', {}, [aRule({ kind: 'allow', byTitle: true })]],
      [
        'an “Always” rule',
        {},
        [
          aRule({
            kind: 'exact',
            digest: models.exactRequests.ofRequest(REQUEST, INPUT, "floor's folder"),
          }),
        ],
      ],
    ])('asks under %s, offers no “Always” and says so on its card', async (_, how, rules) => {
      // Arrange
      const { permissions, pending } = await watched(how, {
        limits: {
          broken: async () => undefined,
          allowed: async (_task, request, digest) =>
            models.ruleMatching.allowedBy(rules, request, digest),
        },
      });

      // Act
      void permissions.ask('task-1', UNREAD, INPUT);
      await flush();

      // Assert
      expect([pending()?.partlyUnread, pending()?.always]).toEqual([true, undefined]);
    });

    it('is still refused by a limit that matches what was read', async () => {
      // Arrange
      const { permissions } = await watched(
        {},
        { limits: { broken: async () => ({ title: 'No tests' }), allowed: async () => undefined } },
      );

      // Act
      const decision = await permissions.ask('task-1', UNREAD, INPUT);

      // Assert
      expect(decision).toMatchObject({ limit: 'No tests' });
    });

    it('gives its command no pass to start', async () => {
      // Arrange
      const { journal, permissions, pending } = await watched();
      const start = { command: 'npm', args: ['test'] };
      void permissions.ask('task-1', { ...UNREAD, starts: start }, INPUT);
      await flush();
      permissions.answer('task-1', cardOf(journal), 'ok');

      // Act
      void permissions.commandToStart('task-1', {
        ...start,
        env: {},
        cwd: '/work',
        taskFolder: '/work',
      });
      await flush();

      // Assert
      expect(pending()).toBeDefined();
    });
  });

  it('keeps the cut mark of a text already cut in what it lists as done under your name', async () => {
    // Arrange
    const { permissions, goneAhead } = await watched({ runMode: 'yolo' });

    // Act
    await permissions.ask(
      'task-1',
      {
        ...REQUEST,
        title: 'git push',
        detail: 'abc…',
        detailCut: 7,
      },
      'none',
    );

    // Assert
    expect(goneAhead).toHaveBeenCalledWith(expect.objectContaining({ detailCut: 7 }));
  });
});
