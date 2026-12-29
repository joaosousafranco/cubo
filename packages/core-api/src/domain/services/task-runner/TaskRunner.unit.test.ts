import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
import { ACCESS_OPTIONS } from '@cubo/contract/kernel/FolderAccess';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { CountingToolGrants } from '../../../../test/CountingToolGrants';
import { FakeAgentRuntime, FakeAgentSession } from '../../../../test/FakeAgentRuntime';
import { FakeCheckpoints } from '../../../../test/FakeCheckpoints';
import { FakeTaskCopies } from '../../../../test/FakeTaskCopies';
import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import { FixedSettings } from '../../../../test/FixedSettings';
import { InMemoryAttachmentStore } from '../../../../test/InMemoryAttachmentStore';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { listeningOffice } from '../../../../test/ListeningOffice';
import { TestModels } from '../../../../test/TestModels';
import {
  FakeWorktrees,
  FixedClock,
  ReadableDigest,
  RecordingEvents,
  SequentialIds,
  TEST_NOW,
} from '../../../../test/TestSystem';
import { TestTaskRunner } from '../../../../test/TestTaskRunner';
import { AgentRequestFailure } from '../../models/AgentRequestFailure';
import type { AgentType } from '../../models/AgentType';
import { BrowserFailure } from '../../models/BrowserFailure';
import { CommandNotAllowedFailure } from '../../models/CommandNotAllowedFailure';
import type { Floor } from '../../models/Floor';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { DEFAULT_SETTINGS, type OfficeSettings } from '../../models/OfficeSettings';
import type { Rule, RulePlace } from '../../models/Rule';
import type { Skill } from '../../models/Skill';
import type { StaffMember } from '../../models/StaffMember';
import type { Task } from '../../models/Task';
import { DESK_TITLE } from '../../models/Task';
import { STALLED_TURN } from '../../models/Teamwork';
import { UncheckedRequests } from '../../models/UncheckedRequests';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
import type { AgentRuntime, AgentTerminals, TurnFailure } from '../../ports/AgentRuntime';
import type { Checkpoints } from '../../ports/Checkpoints';
import type { HarnessRuntime } from '../../ports/HarnessRuntime';
import type { ActingLog } from '../acting-log/ActingLog';
import { CompactingRuntime } from '../compacting-runtime/CompactingRuntime';
import type { FloorLead } from '../floor-lead/FloorLead';
import type { HarnessFolderSync } from '../harness-folder-sync/HarnessFolderSync';
import type { KeptScriptsService } from '../kept-scripts-service/KeptScriptsService';
import type { NotebookService } from '../notebook-service/NotebookService';
import { PermissionDesk } from '../permission-desk/PermissionDesk';
import type { PlaybookRunner } from '../playbook-runner/PlaybookRunner';
import type { ReviewDesk } from '../review-desk/ReviewDesk';
import type { RuleReviewer } from '../rule-reviewer/RuleReviewer';
import type { RulesService } from '../rules-service/RulesService';
import type { SidePaneTestBrowsers } from '../side-pane-test-browsers/SidePaneTestBrowsers';
import type { SkillLibrary } from '../skill-library/SkillLibrary';
import type { SpecChangeService } from '../spec-change-service/SpecChangeService';
import type { SpecService } from '../spec-service/SpecService';
import { TaskContextResolver } from '../task-context-resolver/TaskContextResolver';
import { TaskJournal } from '../task-journal/TaskJournal';
import { CONTINUE_PROMPT, TaskPrompts } from '../task-prompts/TaskPrompts';
import type { TaskStaffing } from '../task-staffing/TaskStaffing';
import type { TaskTerminals, TerminalOwner } from '../task-terminals/TaskTerminals';
import { TaskTurns } from '../task-turns/TaskTurns';
import type { TeamworkService } from '../teamwork-service/TeamworkService';
import type { TemporaryStaff } from '../temporary-staff/TemporaryStaff';
import type { ToolsService } from '../tools-service/ToolsService';
import type { TurnReader } from '../turn-reader/TurnReader';
import { STALL_MS, TurnWatch } from '../turn-watch/TurnWatch';
import type { TokenRecorder, UsageLedger } from '../usage-ledger/UsageLedger';
import { KEPT_NOTE, STEER_PREFIX, type TaskRunner } from './TaskRunner';

/** The id of the card on show. */
const cardOf = (journal: TaskJournal, taskId = 'task-1'): string =>
  journal.get(taskId)?.pendingPermission?.id ?? 'no-card';

const models = new TestModels();

/** The rules a task follows, as a test gives them. */
type RuleSource = {
  forPlace(place: RulePlace): readonly Pick<Rule, 'kind' | 'title' | 'text' | 'limitOn'>[];
};
/** Writes a floor's library into its harness folder, as a test sees it. */
type HarnessFolders = { sync(floorId: string, harness: Harness): Promise<unknown> };

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Checkpoints a test does not look at: none is kept. */
const NO_CHECKPOINTS = mock<Checkpoints>({
  take: async () => Fail(new WorkspaceFailure('no checkpoints here')),
  drop: async () => undefined,
});

/** Terminals a test does not look at. */
const NO_TERMINALS = mock<AgentTerminals>();

class FakeStaffer extends TaskTurns {
  readonly staffed: string[] = [];
  assignTo: string | undefined = 'staff-1';
  private release: (() => void) | undefined;
  hold = false;

  constructor(private readonly journal: TaskJournal) {
    super(
      mock<TaskStaffing>(),
      mock<TeamworkService>(),
      mock<PlaybookRunner>(),
      mock<ReviewDesk>(),
      mock<TurnReader>(),
      mock<TemporaryStaff>(),
    );
  }

  override async staffWaiting(task: Task): Promise<boolean> {
    this.staffed.push(task.id);
    if (this.hold) await new Promise<void>((resolve) => (this.release = resolve));
    if (!this.assignTo) return false;
    this.journal.save(models.taskLifecycle.assignTask(task, this.assignTo, TEST_NOW));
    return true;
  }

  finish(): void {
    this.release?.();
  }

  readonly ended: string[] = [];

  /** Keeps the end of a turn under way until `finish`, as a report slow to go out does. */
  holdEnd = false;

  override async turnEnded(task: Task): Promise<void> {
    this.ended.push(task.id);
    if (this.holdEnd) await new Promise<void>((resolve) => (this.release = resolve));
  }
}

function setup(
  options: {
    tasks?: Task[];
    staff?: StaffMember[];
    settings?: Partial<OfficeSettings>;
    harness?: Harness;
    floor?: Floor;
    floors?: Floor[];
    agentType?: AgentType;
    agentTypes?: AgentType[];
    /** The library's skills a type uses, read each time a session opens or its instructions are refreshed. */
    skillsFor?: (agentType: AgentType) => readonly Skill[];
    testBrowsers?: FakeTestBrowsers;
    rules?: RuleSource;
    usage?: TokenRecorder;
    terminals?: {
      forTask?(owner: TerminalOwner): AgentTerminals;
      busy?(taskId: string): boolean;
    };
    copies?: FakeTaskCopies;
    harnessFolders?: HarnessFolders;
    checkpoints?: FakeCheckpoints;
    toolsOffline?: boolean;
    /** The blocks a first prompt starts with: the floor's notebook, its kept scripts and its spec's index. */
    opening?: { notebook: string; scripts: string; tools?: string; spec: string };
    /** Runs the sessions through the compacting runtime, as the office does. */
    compacting?: boolean;
  } = {},
) {
  const floors = new InMemoryRepository<Floor>(options.floors ?? [options.floor ?? aFloor()]);
  const staff = new InMemoryRepository<StaffMember>(options.staff ?? [aStaffMember()]);
  const agentTypes = new InMemoryRepository<AgentType>(
    options.agentTypes ?? [options.agentType ?? anAgentType()],
  );
  const harnesses = new InMemoryRepository<Harness>([options.harness ?? aHarness()]);
  const tasks = new InMemoryRepository<Task>(options.tasks ?? [aTask()]);
  const events = new RecordingEvents();
  const clock = new FixedClock();
  const journal = new TaskJournal(
    tasks,
    new InMemoryTranscriptStore(),
    events,
    clock,
    new SequentialIds(),
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  const runtime = new FakeAgentRuntime();
  const officeRuntime: AgentRuntime = options.compacting
    ? new CompactingRuntime(
        mock<HarnessRuntime>(runtime),
        new FixedSettings({ ...DEFAULT_SETTINGS, ...options.settings }),
        clock,
        models.compaction,
      )
    : runtime;
  const permissions = new PermissionDesk(
    journal,
    clock,
    new InMemoryRepository<AgentType>(),
    mock<ActingLog>({ goneAhead: () => undefined }),
    mock<RulesService>({ broken: async () => undefined, allowed: async () => undefined }),
    models.permissionPolicy,
    models.taskLifecycle,
    mock<SpecChangeService>({ approved: async () => undefined }),
    listeningOffice(),
    new SequentialIds(),
    mock<FloorLead>({ answerMidTurn: async () => ({ kind: 'user' as const }) }),
    new WrittenOutTexts(),
    models.exactRequests,
    models.requestKinds,
    mock<RuleReviewer>({ applies: () => false, forget: () => undefined }),
    new UncheckedRequests(models.browser),
    new InMemoryRepository<Harness>(),
  );
  const settings = { ...DEFAULT_SETTINGS, ...options.settings };
  const staffer = new FakeStaffer(journal);
  const worktrees = new FakeWorktrees();
  const attachments = new InMemoryAttachmentStore();
  const tools = new CountingToolGrants();
  if (!options.toolsOffline) tools.listen('http://127.0.0.1:4517/mcp');
  const runner = new TestTaskRunner(
    options.copies !== undefined,
    journal,
    new TaskContextResolver(
      floors,
      staff,
      agentTypes,
      harnesses,
      mock<SkillLibrary>({ forType: options.skillsFor ?? (() => []) }),
      models.floorRules,
      models.floorLibrary,
    ),
    officeRuntime,
    permissions,
    new FixedSettings(settings),
    clock,
    staffer,
    tools,
    worktrees,
    attachments,
    mock<SidePaneTestBrowsers>(
      options.testBrowsers ?? {
        open: async () => Fail(new BrowserFailure('no test browser')),
        close: async () => undefined,
        closeAll: async () => undefined,
      },
    ),
    mock<RulesService>(options.rules ?? { forPlace: () => [] }),
    mock<UsageLedger>({
      record: () => undefined,
      recordCompaction: () => undefined,
      ...options.usage,
    }),
    mock<NotebookService>({ open: () => options.opening?.notebook ?? '' }),
    options.checkpoints ?? NO_CHECKPOINTS,
    mock<TaskTerminals>({ forTask: () => NO_TERMINALS, busy: () => false, ...options.terminals }),
    options.copies ?? new FakeTaskCopies(),
    mock<HarnessFolderSync>(options.harnessFolders ?? { sync: async () => undefined }),
    new TaskPrompts(models.playbookRules),
    models.staffing,
    models.taskLifecycle,
    models.agentTypeRules,
    models.modelChoice,
    models.instructions,
    models.worktreeNames,
    models.teamwork,
    models.ruleMatching,
    models.harnessRules,
    models.permissionPolicy,
    models.officeTools,
    models.folderAccess,
    models.tokens,
    models.attachments,
    new TurnWatch(clock),
    mock<KeptScriptsService>({ open: async () => options.opening?.scripts ?? '' }),
    mock<ToolsService>({ open: async () => options.opening?.tools ?? '' }),
    mock<SpecService>({ open: () => options.opening?.spec ?? '' }),
    new ReadableDigest(),
  );
  return {
    clock,
    agentTypes,
    journal,
    runtime,
    runner,
    permissions,
    events,
    staff,
    staffer,
    tools,
    worktrees,
    attachments,
  };
}

async function started(options: Parameters<typeof setup>[0] = {}) {
  return startedFrom(setup(options));
}

/** Starts the first task of a context set up beforehand. */
async function startedFrom(context: ReturnType<typeof setup>) {
  await context.journal.load();
  void context.runner.start('task-1', { kind: 'first' });
  await flush();
  return context;
}

async function transcriptOf(journal: TaskJournal, taskId = 'task-1') {
  const [entries] = await journal.transcript(taskId);
  return entries!;
}

/** The texts of a task's notices, in order. */
async function noticesOf(journal: TaskJournal): Promise<string[]> {
  return (await transcriptOf(journal)).flatMap((entry) =>
    entry.kind === 'notice' ? [entry.text] : [],
  );
}

describe('TaskRunner', () => {
  describe('harness folder', () => {
    it('writes the floor’s library into its harness folder as the task starts', async () => {
      // Arrange
      const calls: { floorId: string; harnessId: string }[] = [];
      const harnessFolders: HarnessFolders = {
        sync: async (floorId, harness) => {
          calls.push({ floorId, harnessId: harness.id });
        },
      };

      // Act
      const { runner } = await started({ harnessFolders });

      // Assert
      expect({ calls, open: runner.hasSession('task-1') }).toEqual({
        calls: [{ floorId: 'floor-1', harnessId: 'harness-1' }],
        open: true,
      });
    });

    it('starts the task even when writing the harness folder fails', async () => {
      // Arrange
      const harnessFolders: HarnessFolders = {
        sync: () => Promise.reject(new Error('read-only')),
      };

      // Act
      const { runner } = await started({ harnessFolders });

      // Assert
      expect(runner.hasSession('task-1')).toBe(true);
    });
  });

  describe('test browser', () => {
    const tester = anAgentType({ tools: ['browser', 'terminal'] });

    it('gives a type that tests in a browser one of the task’s own, and tells its agent', async () => {
      // Arrange
      const testBrowsers = new FakeTestBrowsers();

      // Act
      const { runtime } = await started({ agentType: tester, testBrowsers });

      // Assert
      expect({
        opened: testBrowsers.opened,
        servers: runtime.requests[0]?.servers,
        told: runtime.requests[0]?.instructions.endsWith('\n\n## Your test browser'),
      }).toEqual({
        opened: [{ floorId: 'floor-1', taskId: 'task-1' }],
        servers: [
          { name: 'browser', command: 'node', args: ['cli.js', '--cdp-endpoint', 'ws://task-1'] },
        ],
        told: true,
      });
    });

    it('gives none to a type that does not use one, nor where the office has none', async () => {
      // Arrange
      const testBrowsers = new FakeTestBrowsers();

      // Act
      const without = await started({ agentType: anAgentType({ tools: ['web'] }), testBrowsers });
      const officeWithout = await started({ agentType: tester });

      // Assert
      expect([
        testBrowsers.opened,
        without.runtime.requests[0]?.servers,
        officeWithout.runtime.requests[0]?.servers,
      ]).toEqual([[], undefined, undefined]);
    });

    it('goes on without one when it cannot start, saying so in the task', async () => {
      // Arrange
      const testBrowsers = new FakeTestBrowsers();
      testBrowsers.failing = 'Chrome is not installed.';

      // Act
      const { runtime, journal } = await started({ agentType: tester, testBrowsers });

      // Assert
      expect([runtime.requests[0]?.servers, (await transcriptOf(journal))[0]]).toEqual([
        undefined,
        {
          kind: 'notice',
          id: 'entry-1',
          severity: 'warning',
          text: 'This task has no test browser: Chrome is not installed. It goes on without one.',
          at: TEST_NOW,
        },
      ]);
    });

    it('closes the browser when the session cannot open, when the task closes, and all of them on shutdown', async () => {
      // Arrange
      const failed = new FakeTestBrowsers();
      const failing = setup({ agentType: tester, testBrowsers: failed });
      failing.runtime.nextFailure = new HarnessUnavailableFailure('fake', 'gone');
      await failing.journal.load();
      await failing.runner.start('task-1', { kind: 'first' });
      const testBrowsers = new FakeTestBrowsers();
      const { runtime, runner } = await started({ agentType: tester, testBrowsers });
      runtime.lastSession.finishTurn();
      await flush();

      // Act
      await runner.close('task-1');
      await runner.shutdown();

      // Assert
      expect([failed.closed, testBrowsers.closed, testBrowsers.closedAll]).toEqual([
        ['task-1'],
        ['task-1'],
        1,
      ]);
    });
  });

  describe('tokens', () => {
    const TOKENS = { input: 10, output: 5, cachedRead: 100, cachedWrite: 20, total: 135 };

    it('adds each turn’s tokens to the task and the ledger, telling a session’s later turns', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime, runner, journal } = await started({
        usage: { record: (turn) => turns.push(turn) },
      });
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Act
      void runner.send('task-1', 'And the docs');
      await flush();
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect({
        tokens: journal.get('task-1')!.tokens,
        cache: journal.get('task-1')!.cache,
        turns: turns.map((turn) => turn.warm),
      }).toEqual({
        tokens: 270,
        cache: { read: 200, input: 260 },
        turns: [false, true],
      });
      expect(turns[0]).toEqual({
        floorId: 'floor-1',
        subject: {
          kind: 'task',
          id: 'task-1',
          title: 'Fix the bug',
          agentTypeId: 'software-engineer',
          staffId: 'staff-1',
        },
        tokens: TOKENS,
        warm: false,
        run: { harnessId: 'harness-1', modelId: 'opus', modelName: 'Opus' },
      });
    });

    it.each([
      [undefined, { harnessId: 'harness-1' }],
      ['unlisted', { harnessId: 'harness-1', modelId: 'unlisted' }],
    ])('names only what is known of the model a turn ran on (%s)', async (modelId, run) => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime } = await started({ usage: { record: (turn) => turns.push(turn) } });
      runtime.lastSession.controls = { ...runtime.lastSession.controls, currentModelId: modelId };

      // Act
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect(turns[0]?.run).toEqual(run);
    });

    it('counts the office’s compactions of a task in the ledger, under the task its tokens count for', async () => {
      // Arrange
      const compactions: Parameters<NonNullable<TokenRecorder['recordCompaction']>>[0][] = [];
      const { runtime } = await started({
        usage: {
          record: () => undefined,
          recordCompaction: (compaction) => compactions.push(compaction),
        },
      });
      const record = { at: TEST_NOW, reason: 'mid-turn', before: 210_000, after: 40_000 } as const;

      // Act
      runtime.lastSession.emit({ type: 'compaction', record });
      runtime.lastSession.emit({ type: 'usage', usage: { used: 40_000, size: 200_000 } });

      // Assert
      expect(compactions).toEqual([
        {
          floorId: 'floor-1',
          subject: {
            kind: 'task',
            id: 'task-1',
            title: 'Fix the bug',
            agentTypeId: 'software-engineer',
            staffId: 'staff-1',
          },
          record,
        },
      ]);
    });

    it('counts no compaction without a ledger that takes them', async () => {
      // Arrange
      const { runtime, journal } = await started({ usage: { record: () => undefined } });

      // Act
      runtime.lastSession.emit({
        type: 'compaction',
        record: { at: TEST_NOW, reason: 'mid-turn', before: 210_000 },
      });

      // Assert
      expect(journal.get('task-1')!.compactions).toHaveLength(1);
    });

    it('counts no compaction that ends after its task was closed or removed', async () => {
      // Arrange
      const compactions: unknown[] = [];
      const { runtime, journal } = await started({
        usage: {
          record: () => undefined,
          recordCompaction: (compaction) => compactions.push(compaction),
        },
      });
      const session = runtime.lastSession;
      const record = { at: TEST_NOW, reason: 'mid-turn', before: 210_000 } as const;

      // Act
      journal.save({ ...journal.get('task-1')!, status: 'closed' });
      session.emit({ type: 'compaction', record });
      journal.remove('task-1');
      session.emit({ type: 'compaction', record });

      // Assert
      expect(compactions).toEqual([]);
    });

    it('counts a turn without a ledger, and one of a task without its person', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const plain = await started();
      const unstaffed = await started({ usage: { record: (turn) => turns.push(turn) } });
      unstaffed.journal.save({ ...unstaffed.journal.get('task-1')!, staffId: undefined });

      // Act
      plain.runtime.lastSession.finishTurn('end_turn', TOKENS);
      unstaffed.runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect({ plain: plain.journal.get('task-1')!.tokens, subject: turns[0]?.subject }).toEqual({
        plain: 135,
        subject: {
          kind: 'task',
          id: 'task-1',
          title: 'Fix the bug',
          agentTypeId: 'software-engineer',
        },
      });
    });

    const aRepeat = () => ({
      instruction: 'Tidy up',
      everySeconds: 3600,
      paused: false,
      runs: 1,
      quietRuns: 0,
    });

    it('counts a repeating task’s turn against automations', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime, journal } = await started({ usage: { record: (turn) => turns.push(turn) } });
      journal.save({ ...journal.get('task-1')!, repeat: aRepeat() });

      // Act
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect(turns[0]?.subject.kind).toBe('automation');
    });

    it('counts an app lead’s turn against apps', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime, journal } = await started({ usage: { record: (turn) => turns.push(turn) } });
      journal.save({ ...journal.get('task-1')!, startedByApp: 'project-pulse' });

      // Act
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect(turns[0]?.subject.kind).toBe('app');
    });

    it('counts a sub-task against the automation it is part of', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime, journal } = await started({ usage: { record: (turn) => turns.push(turn) } });
      journal.save({ ...aTask(), id: 'auto', repeat: aRepeat() });
      journal.save({ ...journal.get('task-1')!, parentTaskId: 'auto' });

      // Act
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect(turns[0]?.subject.kind).toBe('automation');
    });

    it('counts a sub-task whose parent is gone as a plain task', async () => {
      // Arrange
      const turns: Parameters<TokenRecorder['record']>[0][] = [];
      const { runtime, journal } = await started({ usage: { record: (turn) => turns.push(turn) } });
      journal.save({ ...journal.get('task-1')!, parentTaskId: 'vanished' });

      // Act
      runtime.lastSession.finishTurn('end_turn', TOKENS);
      await flush();

      // Assert
      expect(turns[0]?.subject.kind).toBe('task');
    });
  });

  describe('terminals', () => {
    function terminalsFor() {
      const owners: TerminalOwner[] = [];
      const terminals: AgentTerminals = {
        create: async () => Ok('tab-1'),
        output: () => Ok({ output: '', truncated: false, exited: false }),
        waitForExit: async () => Ok({}),
        kill: () => Ok(undefined),
        release: () => Ok(undefined),
      };
      return {
        owners,
        source: {
          forTask: (owner: TerminalOwner) => {
            owners.push(owner);
            return terminals;
          },
        },
        terminals,
      };
    }

    it('gives the agent terminals on its floor, in its task’s folder', async () => {
      // Arrange
      const { owners, source, terminals } = terminalsFor();

      // Act
      const { runtime } = await started({ terminals: source });

      // Assert
      expect({ owners, given: runtime.requests[0]?.terminals }).toEqual({
        owners: [{ floorId: 'floor-1', taskId: 'task-1', name: 'Rita', cwd: '/work/orders-api' }],
        given: terminals,
      });
    });

    it('gives none to a type whose people may not run commands', async () => {
      // Arrange
      const { owners, source } = terminalsFor();

      // Act
      const { runtime } = await started({
        terminals: source,
        agentType: anAgentType({ mayRun: false }),
      });

      // Assert
      expect({ owners, given: runtime.requests[0]?.terminals }).toEqual({
        owners: [],
        given: undefined,
      });
    });

    const START = {
      command: 'npm',
      args: ['test'],
      env: {},
      cwd: '/work/orders-api',
      taskFolder: '/work/orders-api',
    };

    it('tells the desk the folder the task works in', async () => {
      // Arrange
      const { runtime, permissions } = await started();

      // Act
      const folder = permissions['folders'].get('task-1');

      // Assert
      expect(folder).toBe(runtime.requests[0]?.cwd);
      expect(folder).toBeDefined();
    });

    it('starts a terminal in the turn after a cancelled one', async () => {
      // Arrange
      const { runner, runtime, permissions, journal } = await started();
      await runner.interrupt('task-1', 'Carry on');
      await flush();

      // Act
      void permissions.commandToStart('task-1', START);
      await flush();

      // Assert
      expect({
        running: runtime.lastSession.turnRunning,
        card: journal.get('task-1')!.pendingPermission?.title,
      }).toEqual({ running: true, card: 'npm test' });
    });

    it('withdraws the card that still waits when its turn ends', async () => {
      // Arrange
      const { runtime, permissions, journal } = await started();
      let refused: unknown;
      void permissions.commandToStart('task-1', START).then(([, failure]) => (refused = failure));
      await flush();

      // Act
      runtime.lastSession.finishTurn();
      await flush();

      // Assert
      expect({ refused, card: journal.get('task-1')!.pendingPermission }).toEqual({
        refused: new CommandNotAllowedFailure('withdrawn'),
      });
    });
  });

  describe('rules', () => {
    it('sends the rules of the task’s place before each prompt, as they are when it is sent', async () => {
      // Arrange
      let rule = 'Write the test first.';
      const rules: RuleSource = {
        forPlace: (place) =>
          place.floorId === 'floor-1'
            ? [
                { kind: 'instruction', title: 'Tests first', text: rule },
                { kind: 'limit', title: 'Secrets', text: '.env*', limitOn: 'path' },
                { kind: 'limit', title: 'Force', text: 'git push*--force', limitOn: 'command' },
                { kind: 'check', title: 'Build', text: 'npm run build' },
              ]
            : [],
      };
      const { runtime, runner } = await started({ rules });
      runtime.lastSession.finishTurn();
      await flush();
      rule = 'Write the test before the code.';

      // Act
      void runner.send('task-1', 'And the docs');
      await flush();

      // Assert
      expect(runtime.lastSession.prompts.map((prompt) => prompt.split('\n\n').slice(0, 2))).toEqual(
        [
          [
            '[Limits: the office denies these]\n- Secrets: no edits to .env*\n- Force: no commands matching git push*--force\nIf one of these covers an edit or a command that is refused, the office may have refused it without asking anyone, even where your harness says the user did.',
            '[Rules: follow these in everything you do]\n- Tests first: Write the test first.',
          ],
          [
            '[Limits: the office denies these]\n- Secrets: no edits to .env*\n- Force: no commands matching git push*--force\nIf one of these covers an edit or a command that is refused, the office may have refused it without asking anyone, even where your harness says the user did.',
            '[Rules: follow these in everything you do]\n- Tests first: Write the test before the code.',
          ],
        ],
      );
    });
  });

  describe('happy path', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('opens a session in the floor folder with the person instructions and sends the prompt', async () => {
      const { runtime, journal } = await started();

      expect(runtime.requests[0]).toEqual(
        expect.objectContaining({
          cwd: '/work/orders-api',
          instructions: expect.stringContaining(
            '## Who you are\nYou are Rita, of the agent type Software Engineer, in the Engineering department.',
          ),
        }),
      );
      expect(runtime.lastSession.prompts).toEqual(['Fix the bug']);
      expect(journal.get('task-1')).toEqual(
        expect.objectContaining({ status: 'working', sessionId: 'session-1', turns: 1 }),
      );
      expect(await transcriptOf(journal)).toEqual([
        { kind: 'user', id: 'entry-1', text: 'Fix the bug', at: TEST_NOW },
      ]);
    });

    it('gives the session the office’s tools with a key for its task, good until the task closes', async () => {
      // Arrange
      const { runtime, runner, tools } = await started();
      const given = runtime.requests[0]!.tools!;
      runtime.lastSession.finishTurn();
      await flush();

      // Act
      await runner.close('task-1');

      // Assert
      expect({ given, after: tools.taskFor(given.token) }).toEqual({
        given: { name: 'cubo', url: 'http://127.0.0.1:4517/mcp', token: 'key-1' },
        after: undefined,
      });
    });

    it('starts the session without office tools while the office’s server is not listening', async () => {
      // Arrange
      const context = setup({ toolsOffline: true });

      // Act
      const { runtime } = await startedFrom(context);

      // Assert
      expect(runtime.requests[0]!.tools).toBeUndefined();
    });

    describe('on a git floor', () => {
      const gitFloor = aFloor({ git: { baseBranch: 'main' } });
      const worktree = {
        repository: '/work/orders-api',
        path: '/work/orders-api.worktrees/rita-task1',
        branch: 'office/rita-task1',
      };

      it('works in a worktree of its own, made the first time the task starts', async () => {
        // Act
        const { runtime, journal, worktrees } = await started({ floor: gitFloor });

        // Assert
        expect({
          made: worktrees.made,
          cwd: runtime.requests[0]!.cwd,
          saved: journal.get('task-1')!.worktree,
        }).toEqual({ made: [worktree], cwd: worktree.path, saved: worktree });
      });

      it('runs the floor director’s desk in the floor’s folder, with no worktree or branch of its own', async () => {
        // Act
        const { runtime, journal, worktrees } = await started({
          floor: gitFloor,
          tasks: [aTask({ desk: true })],
        });

        // Assert
        expect({
          made: worktrees.made,
          cwd: runtime.requests[0]!.cwd,
          saved: journal.get('task-1')!.worktree,
        }).toEqual({ made: [], cwd: gitFloor.path, saved: undefined });
      });

      it('carries on in the worktree it already has', async () => {
        // Act
        const { runtime, worktrees } = await started({
          floor: gitFloor,
          tasks: [aTask({ worktree })],
        });

        // Assert
        expect({ made: worktrees.made, cwd: runtime.requests[0]!.cwd }).toEqual({
          made: [],
          cwd: worktree.path,
        });
      });

      it('asks when it may not make the worktree beside the repository, and makes it once the person fixed it', async () => {
        // Arrange
        const context = setup({ floor: gitFloor });
        context.worktrees.refused = true;
        await startedFrom(context);
        const asked = context.journal.get('task-1')?.pendingPermission;
        context.worktrees.refused = false;

        // Act
        context.permissions.answer('task-1', cardOf(context.journal), ACCESS_OPTIONS.retry);
        await flush();

        // Assert
        expect({
          title: asked?.title,
          options: asked?.options.map((option) => option.id),
          access: asked?.access,
          cwd: context.runtime.requests[0]?.cwd,
        }).toEqual({
          title: "Cubo may not make the task's folder in /work",
          options: [ACCESS_OPTIONS.retry, ACCESS_OPTIONS.inPlace, ACCESS_OPTIONS.cancel],
          access: {
            folder: '/work',
            need: 'write',
            paths: ['/work'],
            more: 0,
            system: 'linux',
            fix: 'sudo mkdir …',
          },
          cwd: worktree.path,
        });
      });

      it('works in the floor’s folder directly when it may not make the worktree and the person says so', async () => {
        // Arrange
        const context = setup({ floor: gitFloor });
        context.worktrees.refused = true;
        await startedFrom(context);

        // Act
        context.permissions.answer('task-1', cardOf(context.journal), ACCESS_OPTIONS.inPlace);
        await flush();

        // Assert
        expect({
          cwd: context.runtime.requests[0]?.cwd,
          inPlace: context.journal.get('task-1')?.inPlace,
          notice: (await transcriptOf(context.journal)).find((entry) => entry.kind === 'notice'),
        }).toEqual({
          cwd: '/work/orders-api',
          inPlace: true,
          notice: expect.objectContaining({ text: 'office:worktree-in-place' }),
        });
      });

      it('asks again when the worktree still cannot be made after trying again, and never offers to leave anything out', async () => {
        // Arrange
        const context = setup({ floor: gitFloor });
        context.worktrees.refused = true;
        await startedFrom(context);

        // Act
        context.permissions.answer('task-1', cardOf(context.journal), ACCESS_OPTIONS.retry);
        await flush();

        // Assert
        const asked = context.journal.get('task-1')?.pendingPermission;
        expect({
          id: asked?.id,
          options: asked?.options.map((option) => option.id),
          status: context.journal.get('task-1')?.status,
          opened: context.runtime.requests.length,
        }).toEqual({
          id: 'permission-2',
          options: [ACCESS_OPTIONS.retry, ACCESS_OPTIONS.inPlace, ACCESS_OPTIONS.cancel],
          status: 'waiting',
          opened: 0,
        });
      });

      it('stops the task when the person cancels the question about its worktree, leaving no worktree', async () => {
        // Arrange
        const context = setup({ floor: gitFloor });
        context.worktrees.refused = true;
        await startedFrom(context);

        // Act
        context.permissions.answer('task-1', cardOf(context.journal), ACCESS_OPTIONS.cancel);
        await flush();

        // Assert
        expect({
          status: context.journal.get('task-1')?.status,
          cancelled: context.journal.get('task-1')?.cancelledAt !== undefined,
          failure: context.journal.get('task-1')?.failure,
          made: context.worktrees.made,
          opened: context.runtime.requests.length,
        }).toEqual({ status: 'stopped', cancelled: true, failure: undefined, made: [], opened: 0 });
        expect((await transcriptOf(context.journal)).at(-1)).toMatchObject({
          kind: 'notice',
          severity: 'info',
          text: 'office:access-cancelled',
        });
      });

      it('never offers an attempt of a race the floor’s folder when it may not make its worktree', async () => {
        // Arrange
        const context = setup({
          floor: gitFloor,
          tasks: [aTask({ race: { id: 'race-1', attempt: 1, of: 2 } })],
        });
        context.worktrees.refused = true;

        // Act
        await startedFrom(context);

        // Assert
        expect(
          context.journal.get('task-1')?.pendingPermission?.options.map((option) => option.id),
        ).toEqual([ACCESS_OPTIONS.retry, ACCESS_OPTIONS.cancel]);
      });

      it('fails the task when git cannot make its worktree', async () => {
        // Arrange
        const context = setup({ floor: gitFloor });
        context.worktrees.failOn('create', 'git worktree add failed: no space');
        await context.journal.load();

        // Act
        await context.runner.start('task-1', { kind: 'first' });

        // Assert
        expect({ requests: context.runtime.requests, task: context.journal.get('task-1') }).toEqual(
          {
            requests: [],
            task: expect.objectContaining({
              status: 'failed',
              failure: { reason: 'connection', message: 'git worktree add failed: no space' },
            }),
          },
        );
      });

      it('works a sub-task in its task’s worktree, or in the floor’s folder before the task has one', async () => {
        // Arrange
        const sub = aTask({ id: 'task-1', parentTaskId: 'task-0' });
        const withWorktree = setup({
          floor: gitFloor,
          tasks: [sub, aTask({ id: 'task-0', status: 'idle', worktree })],
        });
        const without = setup({
          floor: gitFloor,
          tasks: [sub, aTask({ id: 'task-0', status: 'idle' })],
        });
        await Promise.all([withWorktree.journal.load(), without.journal.load()]);

        // Act
        void withWorktree.runner.start('task-1', { kind: 'first' });
        void without.runner.start('task-1', { kind: 'first' });
        await flush();

        // Assert
        expect({
          cwd: [withWorktree.runtime.requests[0]!.cwd, without.runtime.requests[0]!.cwd],
          made: [...withWorktree.worktrees.made, ...without.worktrees.made],
          own: withWorktree.journal.get('task-1')!.worktree,
        }).toEqual({ cwd: [worktree.path, '/work/orders-api'], made: [], own: undefined });
      });

      it('removes the worktree when the task closes, and closes it even when git keeps the worktree', async () => {
        // Arrange
        const tidy = setup({ floor: gitFloor, tasks: [aTask({ status: 'idle', worktree })] });
        const dirty = setup({ floor: gitFloor, tasks: [aTask({ status: 'idle', worktree })] });
        dirty.worktrees.failOn('remove', 'git worktree remove failed: changes');
        await Promise.all([tidy.journal.load(), dirty.journal.load()]);

        // Act
        await Promise.all([tidy.runner.close('task-1'), dirty.runner.close('task-1')]);

        // Assert
        expect({
          removed: tidy.worktrees.removed,
          dirty: dirty.journal.get('task-1')!.status,
        }).toEqual({ removed: [worktree], dirty: 'closed' });
      });
    });

    describe('on a floor without git', () => {
      const copy = {
        taskId: 'task-1',
        source: '/work/orders-api',
        path: '/office/floors/floor-1/tasks/task-1/copy/files',
      };

      it('works in a copy of its own, made the first time the task starts', async () => {
        // Arrange
        const copies = new FakeTaskCopies();

        // Act
        const { runtime, journal } = await started({ copies });

        // Assert
        expect({
          made: copies.made,
          cwd: runtime.requests[0]?.cwd,
          saved: journal.get('task-1')?.copy,
        }).toEqual({
          made: [copy],
          cwd: copy.path,
          saved: copy,
        });
      });

      it('carries on in the copy it has, and in the floor’s folder once it worked there', async () => {
        // Arrange
        const copies = new FakeTaskCopies();

        // Act
        const withCopy = await started({ copies, tasks: [aTask({ copy })] });
        const before = await started({ copies, tasks: [aTask({ turns: 2 })] });
        const tooLarge = await started({ copies, tasks: [aTask({ inPlace: true })] });

        // Assert
        expect({
          made: copies.made,
          cwd: [withCopy, before, tooLarge].map((context) => context.runtime.requests[0]?.cwd),
        }).toEqual({ made: [], cwd: [copy.path, '/work/orders-api', '/work/orders-api'] });
      });

      it('works in the floor’s folder, and says so, when the folder is too large to copy', async () => {
        // Arrange
        const copies = new FakeTaskCopies();
        copies.tooLarge = true;

        // Act
        const { runtime, journal } = await started({ copies });

        // Assert
        expect({
          cwd: runtime.requests[0]?.cwd,
          inPlace: journal.get('task-1')?.inPlace,
          notice: (await transcriptOf(journal)).find((entry) => entry.kind === 'notice'),
        }).toEqual({
          cwd: '/work/orders-api',
          inPlace: true,
          notice: expect.objectContaining({
            severity: 'warning',
            text: "The floor's folder is too large to copy (over 60000 files, 2861 MB): this task works in it directly, alongside the others.",
          }),
        });
      });

      it('fails an attempt of a race when the folder is too large to copy, and a task whose copy cannot be made', async () => {
        // Arrange
        const tooLarge = new FakeTaskCopies();
        tooLarge.tooLarge = true;
        const broken = new FakeTaskCopies();
        broken.failOn('create', 'The task’s copy could not be made: no space');
        const race = setup({
          copies: tooLarge,
          tasks: [aTask({ race: { id: 'race-1', attempt: 1, of: 2 } })],
        });
        const failing = setup({ copies: broken });
        await Promise.all([race.journal.load(), failing.journal.load()]);

        // Act
        await race.runner.start('task-1', { kind: 'first' });
        await failing.runner.start('task-1', { kind: 'first' });

        // Assert
        expect([
          race.journal.get('task-1')?.failure,
          failing.journal.get('task-1')?.failure,
        ]).toEqual([
          {
            reason: 'connection',
            message:
              "The floor's folder is too large to copy for a race (over 60000 files, 2861 MB).",
          },
          { reason: 'connection', message: 'The task’s copy could not be made: no space' },
        ]);
      });

      describe('when the office may not read some of the folder', () => {
        const refused = Array.from({ length: 21 }, (_, index) => `private/${index}.txt`);

        it('waits on a question listing the first paths, with the fix and the ways forward', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = refused;

          // Act
          const { runtime, journal } = await started({ copies });

          // Assert
          const listed = refused.slice(0, 20).map((path) => `/work/orders-api/${path}`);
          expect({
            status: journal.get('task-1')?.status,
            opened: runtime.requests.length,
          }).toEqual({
            status: 'waiting',
            opened: 0,
          });
          expect(journal.get('task-1')?.pendingPermission).toEqual({
            id: 'permission-1',
            digest: expect.any(String),
            title: 'Cubo may not read 21 paths in /work/orders-api',
            detail: [...listed, 'and 1 more'].join('\n'),
            options: [
              { id: ACCESS_OPTIONS.retry, name: 'Try again', kind: 'allow_once' },
              {
                id: ACCESS_OPTIONS.leaveOut,
                name: 'Leave them out of the copy',
                kind: 'allow_once',
              },
              {
                id: ACCESS_OPTIONS.inPlace,
                name: 'Work in the folder directly',
                kind: 'allow_once',
              },
              { id: ACCESS_OPTIONS.cancel, name: 'Cancel', kind: 'reject_once' },
            ],
            question: true,
            access: {
              folder: '/work/orders-api',
              paths: listed,
              more: 1,
              system: 'linux',
              fix: `sudo chown -R "$USER" '/work/orders-api/private' && sudo chmod -R u+rwX '/work/orders-api/private'`,
              shared: '/work/orders-api/private',
            },
            requestedAt: TEST_NOW,
            beforeSession: true,
          });
        });

        it('counts 300 refused paths in the title, lists 20 and says how many more', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = Array.from({ length: 300 }, (_, index) => `private/${index}.txt`);

          // Act
          const { journal } = await started({ copies });

          // Assert
          const asked = journal.get('task-1')?.pendingPermission;
          expect({
            title: asked?.title,
            lines: asked?.detail?.split('\n').length,
            last: asked?.detail?.split('\n').at(-1),
            more: asked?.access?.more,
            listed: asked?.access?.paths.length,
          }).toEqual({
            title: 'Cubo may not read 300 paths in /work/orders-api',
            lines: 21,
            last: 'and 280 more',
            more: 280,
            listed: 20,
          });
        });

        it('asks again, with a question of its own, while the access is still refused after trying again', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { runtime, journal, permissions } = await started({ copies });
          const first = journal.get('task-1')?.pendingPermission?.id;

          // Act
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.retry);
          await flush();
          const second = journal.get('task-1')?.pendingPermission?.id;
          copies.refused = [];
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.retry);
          await flush();

          // Assert
          expect({
            ids: [first, second],
            asked: copies.asked.length,
            cwd: runtime.requests[0]?.cwd,
            status: journal.get('task-1')?.status,
            pending: journal.get('task-1')?.pendingPermission,
          }).toEqual({
            ids: ['permission-1', 'permission-2'],
            asked: 3,
            cwd: '/office/floors/floor-1/tasks/task-1/copy/files',
            status: 'working',
            pending: undefined,
          });
        });

        it('can still leave the paths out after trying again found them refused', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { journal, runtime, permissions } = await started({ copies });
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.retry);
          await flush();

          // Act
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.leaveOut);
          await flush();

          // Assert
          expect({ asked: copies.asked, cwd: runtime.requests[0]?.cwd }).toEqual({
            asked: [{}, {}, { leaveOut: true }],
            cwd: '/office/floors/floor-1/tasks/task-1/copy/files',
          });
        });

        it('keeps the task waiting, and the session unopened, for as long as nobody answers', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { runtime, journal } = await started({ copies });

          // Act
          await flush();
          await flush();

          // Assert
          expect({
            status: journal.get('task-1')?.status,
            failure: journal.get('task-1')?.failure,
            opened: runtime.requests.length,
            asked: copies.asked.length,
          }).toEqual({ status: 'waiting', failure: undefined, opened: 0, asked: 1 });
        });

        it('fails the task, without a question, when the copy fails for a reason that is not a refusal', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          copies.failOn('create', 'The task’s copy could not be made: EIO');

          // Act
          const { journal, runtime } = await started({ copies });

          // Assert
          expect({
            pending: journal.get('task-1')?.pendingPermission,
            failure: journal.get('task-1')?.failure,
            opened: runtime.requests.length,
          }).toEqual({
            pending: undefined,
            failure: { reason: 'connection', message: 'The task’s copy could not be made: EIO' },
            opened: 0,
          });
        });

        it('copies the folder again once the person fixed the access and tries again', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { runtime, journal, permissions } = await started({ copies });
          const title = journal.get('task-1')?.pendingPermission?.title;
          copies.refused = [];

          // Act
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.retry);
          await flush();

          // Assert
          expect({
            title,
            asked: copies.asked,
            cwd: runtime.requests[0]?.cwd,
            status: journal.get('task-1')?.status,
          }).toEqual({
            title: 'Cubo may not read 1 path in /work/orders-api',
            asked: [{}, {}],
            cwd: '/office/floors/floor-1/tasks/task-1/copy/files',
            status: 'working',
          });
        });

        it('leaves the paths out of the copy when the person says so, and lists them in the task', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt', 'keys'];
          const { runtime, journal, permissions } = await started({ copies });

          // Act
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.leaveOut);
          await flush();

          // Assert
          expect({
            asked: copies.asked,
            cwd: runtime.requests[0]?.cwd,
            leftOut: journal.get('task-1')?.copy?.leftOut,
            notice: (await transcriptOf(journal)).find((entry) => entry.kind === 'notice'),
          }).toEqual({
            asked: [{}, { leaveOut: true }],
            cwd: '/office/floors/floor-1/tasks/task-1/copy/files',
            leftOut: ['private.txt', 'keys'],
            notice: expect.objectContaining({
              severity: 'warning',
              text: 'office:left-out\nprivate.txt\nkeys',
            }),
          });
        });

        it('works in the floor’s folder directly when the person says so', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { runtime, journal, permissions } = await started({ copies });

          // Act
          permissions.answer('task-1', cardOf(journal), ACCESS_OPTIONS.inPlace);
          await flush();

          // Assert
          expect({
            cwd: runtime.requests[0]?.cwd,
            inPlace: journal.get('task-1')?.inPlace,
            notice: (await transcriptOf(journal)).find((entry) => entry.kind === 'notice'),
          }).toEqual({
            cwd: '/work/orders-api',
            inPlace: true,
            notice: expect.objectContaining({
              severity: 'warning',
              text: 'office:access-in-place',
            }),
          });
        });

        it('never offers an attempt of a race the floor’s folder, which it cannot share', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];

          // Act
          const { journal } = await started({
            copies,
            tasks: [aTask({ race: { id: 'race-1', attempt: 1, of: 2 } })],
          });

          // Assert
          expect(
            journal.get('task-1')?.pendingPermission?.options.map((option) => option.id),
          ).toEqual([ACCESS_OPTIONS.retry, ACCESS_OPTIONS.leaveOut, ACCESS_OPTIONS.cancel]);
        });

        it('stops the task when the person cancels, or stops it while it waits', async () => {
          // Arrange
          const cancelling = new FakeTaskCopies();
          const stopping = new FakeTaskCopies();
          cancelling.refused = ['private.txt'];
          stopping.refused = ['private.txt'];
          const cancelled = await started({ copies: cancelling });
          const stopped = await started({ copies: stopping });

          // Act
          cancelled.permissions.answer('task-1', cardOf(cancelled.journal), ACCESS_OPTIONS.cancel);
          await stopped.runner.stop('task-1');
          await flush();

          // Assert
          expect(
            [cancelled, stopped].map((context) => ({
              status: context.journal.get('task-1')?.status,
              cancelledAt: context.journal.get('task-1')?.cancelledAt,
              opened: context.runtime.requests.length,
              failure: context.journal.get('task-1')?.failure,
            })),
          ).toEqual([
            { status: 'stopped', cancelledAt: expect.any(String), opened: 0, failure: undefined },
            { status: 'stopped', cancelledAt: undefined, opened: 0, failure: undefined },
          ]);
          expect(stopped.runner.hasSession('task-1')).toBe(false);
          const notices = async (context: typeof cancelled) =>
            (await transcriptOf(context.journal)).flatMap((entry) =>
              entry.kind === 'notice' ? [entry.text] : [],
            );
          expect({ cancelled: await notices(cancelled), stopped: await notices(stopped) }).toEqual({
            cancelled: ['office:access-cancelled'],
            stopped: [],
          });
        });

        it('leaves a task dismissed while it waits closed', async () => {
          // Arrange
          const copies = new FakeTaskCopies();
          copies.refused = ['private.txt'];
          const { runner, journal } = await started({ copies });

          // Act
          await runner.dismiss('task-1');
          await flush();

          // Assert
          expect(journal.get('task-1')?.status).toBe('closed');
        });
      });

      it('works a sub-task in its task’s copy', async () => {
        // Arrange
        const copies = new FakeTaskCopies();

        // Act
        const { runtime } = await started({
          copies,
          tasks: [
            aTask({ id: 'task-1', parentTaskId: 'task-0' }),
            aTask({ id: 'task-0', status: 'idle', copy }),
          ],
        });

        // Assert
        expect({ cwd: runtime.requests[0]?.cwd, made: copies.made }).toEqual({
          cwd: copy.path,
          made: [],
        });
      });

      it('removes the copy when the task closes, and says where it stays when it cannot', async () => {
        // Arrange
        const tidy = new FakeTaskCopies();
        const locked = new FakeTaskCopies();
        locked.failOn('remove', 'The task’s copy could not be removed: EBUSY.');
        const tidyContext = setup({ copies: tidy, tasks: [aTask({ status: 'idle', copy })] });
        const lockedContext = setup({ copies: locked, tasks: [aTask({ status: 'idle', copy })] });
        const without = setup({ tasks: [aTask({ status: 'idle', copy })] });
        await Promise.all([
          tidyContext.journal.load(),
          lockedContext.journal.load(),
          without.journal.load(),
        ]);

        // Act
        await tidyContext.runner.close('task-1');
        await lockedContext.runner.close('task-1');
        await without.runner.close('task-1');

        // Assert
        expect({
          removed: tidy.removed,
          status: [lockedContext, without].map((context) => context.journal.get('task-1')?.status),
          notice: (await transcriptOf(lockedContext.journal)).at(-1),
        }).toEqual({
          removed: [copy],
          status: ['closed', 'closed'],
          notice: expect.objectContaining({
            severity: 'warning',
            text: `The task’s copy could not be removed: EBUSY. Close the program holding it and delete ${copy.path} by hand.`,
          }),
        });
      });
    });

    it('marks a colleague’s brief in the conversation as theirs', async () => {
      // Arrange
      const brief =
        'Test it\n\nA sub-task from Rui (Software Engineer), part of the task "Fix VAT". When you finish, …';

      // Act
      const { journal } = await started({
        tasks: [aTask({ prompt: brief, parentTaskId: 'task-0' })],
      });

      // Assert
      expect((await transcriptOf(journal))[0]).toEqual(
        expect.objectContaining({
          kind: 'user',
          from: { kind: 'brief', name: 'Rui (Software Engineer)' },
        }),
      );
    });

    it('ends the turn as idle and records what the agent streamed', async () => {
      const { runtime, journal } = await started();

      runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'Done.' });
      runtime.lastSession.finishTurn();
      await flush();

      expect(journal.get('task-1')!.status).toBe('idle');
      expect((await transcriptOf(journal)).at(-1)).toEqual({
        kind: 'agent',
        id: 'entry-2',
        text: 'Done.',
        at: TEST_NOW,
      });
    });

    it('applies the mapped harness mode for the run mode and the person model', async () => {
      const { runtime, journal } = await started({
        tasks: [aTask({ runMode: 'plan' })],
        staff: [aStaffMember({ modelId: 'sonnet' })],
      });

      expect(runtime.lastSession.modes).toEqual(['plan']);
      expect(runtime.lastSession.models).toEqual(['sonnet']);
      expect(journal.get('task-1')!.controls!.currentModeId).toBe('plan');
    });

    it('sets the harness mode back to the asking mode when the harness moves it, and says so in the journal', async () => {
      // Arrange
      const { runtime, journal } = await started();

      // Act
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
      await flush();

      // Assert
      expect(runtime.lastSession.modes).toEqual(['default']);
      expect(journal.get('task-1')!.controls!.currentModeId).toBe('default');
      expect(await transcriptOf(journal)).toContainEqual(
        expect.objectContaining({
          kind: 'notice',
          text: 'office:mode-set-back',
        }),
      );
    });

    it('sets a plan-first task back to plan mode before its plan is approved', async () => {
      // Arrange
      const { runtime } = await started({ tasks: [aTask({ planFirst: true })] });
      runtime.lastSession.modes.length = 0;

      // Act
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'default' } });
      await flush();

      // Assert
      expect(runtime.lastSession.modes).toEqual(['plan']);
    });

    it('hands the full text of an agent’s request to the permission desk', async () => {
      // Arrange
      const { runtime, permissions } = await started();
      const ask = vi.spyOn(permissions, 'ask');
      const request = { id: 'permission-1', title: 'Run', options: [] };
      const reviewInput = { title: 'Run', input: { command: 'npm publish' } };

      // Act
      void runtime.lastSession.requestPermission(request, reviewInput);

      // Assert
      expect(ask).toHaveBeenCalledWith('task-1', request, reviewInput);
    });

    it('leaves the asking mode alone once the plan is approved, with no reset and no notice', async () => {
      // Arrange
      const { runtime, journal, permissions } = await started({
        tasks: [aTask({ planFirst: true })],
      });
      runtime.lastSession.modes.length = 0;
      const approving = runtime.lastSession.requestPermission({
        id: 'plan-1',
        title: 'Ready to code?',
        toolKind: 'switch_mode',
        options: [{ id: 'go', name: 'Yes', kind: 'allow_once' }],
      });
      await flush();
      permissions.answer('task-1', cardOf(journal), 'go');
      await approving;

      // Act
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'default' } });
      await flush();

      // Assert
      expect({
        modes: runtime.lastSession.modes,
        notices: await noticesOf(journal),
      }).toEqual({ modes: [], notices: [] });
    });

    describe('when the office cannot keep the harness in the mode that asks', () => {
      const failing = (times: number) => {
        let left = times;
        const setMode = FakeAgentSession.prototype.setMode;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          const result = await setMode.call(this, modeId);
          if (left <= 0) return result;
          left -= 1;
          return Fail(new AgentRequestFailure('no'));
        });
      };

      it('tries once more, and says nothing more than the reset when the second try works', async () => {
        // Arrange
        const { runtime, journal } = await started();
        failing(1);

        // Act
        runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        await flush();

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({
          modes: ['default', 'default'],
          status: 'working',
          notices: ['office:mode-set-back'],
        });
      });

      it('stops the task, and says so, when the second try fails too', async () => {
        // Arrange
        const { runtime, journal } = await started();
        failing(2);

        // Act
        runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        await flush();

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({
          modes: ['default', 'default'],
          status: 'stopped',
          notices: ['office:mode-not-kept'],
        });
      });

      it('says so once, and does not stop the task, when the harness has no mode that asks', async () => {
        // Arrange
        const { runtime, journal } = await started({
          harness: aHarness({ modeMap: { manual: 'missing', plan: 'plan' } }),
        });

        // Act
        runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'default' } });
        await flush();

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({ modes: [], status: 'working', notices: ['office:no-asking-mode'] });
      });

      it('resets again when a report of another mode arrives while a reset is under way', async () => {
        // Arrange
        const { runtime, journal } = await started();
        const session = runtime.lastSession;
        const setMode = FakeAgentSession.prototype.setMode;
        let calls = 0;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          calls += 1;
          if (calls === 1) session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
          return setMode.call(this, modeId);
        });

        // Act
        session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        await flush();

        // Assert
        expect({
          modes: session.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({
          modes: ['default', 'default'],
          status: 'working',
          notices: ['office:mode-set-back'],
        });
      });

      it('does not reset again once the harness reports the asking mode during the reset', async () => {
        // Arrange
        const { runtime, journal } = await started();
        const session = runtime.lastSession;
        const setMode = FakeAgentSession.prototype.setMode;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
          session.emit({ type: 'controls', controls: { currentModeId: 'default' } });
          return setMode.call(this, modeId);
        });

        // Act
        session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        await flush();

        // Assert
        expect({
          modes: session.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({ modes: ['default'], status: 'working', notices: ['office:mode-set-back'] });
      });

      it('stops after two resets in a row that the harness keeps undoing', async () => {
        // Arrange
        const { runtime, journal } = await started();
        const session = runtime.lastSession;
        const setMode = FakeAgentSession.prototype.setMode;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
          return setMode.call(this, modeId);
        });

        // Act
        session.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
        await flush();

        // Assert
        expect({
          modes: session.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({
          modes: ['default', 'default'],
          status: 'stopped',
          notices: ['office:mode-not-kept'],
        });
      });
    });

    describe('when the harness is set to the mode that asks as the task starts', () => {
      it('stops the task, and says so, when the mode cannot be set twice', async () => {
        // Arrange
        const setMode = vi.spyOn(FakeAgentSession.prototype, 'setMode');
        setMode.mockImplementation(async function (this: FakeAgentSession, modeId) {
          this.modes.push(modeId);
          return Fail(new AgentRequestFailure('no'));
        });

        // Act
        const { runtime, journal } = await started({ tasks: [aTask({ runMode: 'plan' })] });

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          prompts: runtime.lastSession.prompts,
          notices: await noticesOf(journal),
        }).toEqual({
          modes: ['plan', 'plan'],
          status: 'stopped',
          prompts: [],
          notices: ['office:mode-not-kept'],
        });
      });

      it('carries on when the second try works', async () => {
        // Arrange
        let left = 1;
        const setMode = FakeAgentSession.prototype.setMode;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          const result = await setMode.call(this, modeId);
          if (left <= 0) return result;
          left -= 1;
          return Fail(new AgentRequestFailure('no'));
        });

        // Act
        const { runtime, journal } = await started({ tasks: [aTask({ runMode: 'plan' })] });

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({ modes: ['plan', 'plan'], status: 'working', notices: [] });
      });

      it('carries on, as before, with a harness that has no modes at all', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ runMode: 'plan' })] });
        context.runtime.controls = {
          ...context.runtime.controls,
          modes: [],
          currentModeId: undefined,
        };

        // Act
        const { runtime, journal } = await startedFrom(context);

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({ modes: [], status: 'working', notices: [] });
      });

      it('carries on, as before, when its modes hold no mode that asks', async () => {
        // Arrange
        const harness = aHarness({ modeMap: { manual: 'missing', plan: 'missing' } });

        // Act
        const { runtime, journal } = await started({
          harness,
          tasks: [aTask({ runMode: 'plan' })],
        });

        // Assert
        expect({
          modes: runtime.lastSession.modes,
          status: journal.get('task-1')!.status,
          notices: await noticesOf(journal),
        }).toEqual({ modes: [], status: 'working', notices: [] });
      });
    });

    it('resets once, with one notice, when two reports arrive before the first reset returns', async () => {
      // Arrange
      const { runtime, journal } = await started();
      const setMode = FakeAgentSession.prototype.setMode;
      vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
        this: FakeAgentSession,
        modeId,
      ) {
        await flush();
        return setMode.call(this, modeId);
      });

      // Act
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'plan' } });
      await flush();
      await flush();

      // Assert
      expect({
        modes: runtime.lastSession.modes,
        notices: await noticesOf(journal),
      }).toEqual({ modes: ['default'], notices: ['office:mode-set-back'] });
    });

    it('leaves the harness mode alone when it reports the asking mode', async () => {
      // Arrange
      const { runtime } = await started();

      // Act
      runtime.lastSession.emit({ type: 'controls', controls: { currentModeId: 'default' } });
      await flush();

      // Assert
      expect(runtime.lastSession.modes).toEqual([]);
    });

    it("runs a person's tier on the model their harness maps it to, and a tier without one on the default", async () => {
      // Act
      const mapped = await started({
        staff: [aStaffMember({ modelId: 'tier:standard' })],
        harness: aHarness({ tierMap: { standard: 'sonnet' } }),
      });
      const unmapped = await started({ staff: [aStaffMember({ modelId: 'tier:lite' })] });

      // Assert
      expect({
        mapped: mapped.runtime.lastSession.models,
        unmapped: unmapped.runtime.lastSession.models,
      }).toEqual({
        mapped: ['sonnet'],
        unmapped: [],
      });
    });

    it("fails the task, naming the models on offer, when the person's model is not available", async () => {
      // Act
      const { runtime, journal } = await started({ staff: [aStaffMember({ modelId: 'gpt-old' })] });

      // Assert
      expect({ closed: runtime.lastSession.closed, task: journal.get('task-1') }).toEqual({
        closed: true,
        task: expect.objectContaining({
          status: 'failed',
          failure: {
            reason: 'model',
            message: 'The model "gpt-old" is not available now. Choose another: Opus, Sonnet.',
          },
        }),
      });
    });

    it("sets the person's effort when their model offers it, and leaves it when the harness offers none", async () => {
      // Arrange
      const efforts = [
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
      ];
      const offering = setup({ staff: [aStaffMember({ effort: 'high' })] });
      offering.runtime.controls = { ...offering.runtime.controls, efforts, currentEffortId: 'low' };
      const already = setup({ staff: [aStaffMember({ effort: 'low' })] });
      already.runtime.controls = { ...already.runtime.controls, efforts, currentEffortId: 'low' };

      // Act
      const chosen = await startedFrom(offering);
      const current = await startedFrom(already);
      const none = await started({ staff: [aStaffMember({ effort: 'high' })] });

      // Assert
      expect({
        chosen: chosen.runtime.lastSession.efforts,
        current: current.runtime.lastSession.efforts,
        none: none.runtime.lastSession.efforts,
      }).toEqual({ chosen: ['high'], current: [], none: [] });
    });

    it("fails the task, naming the efforts on offer, when the person's effort is not one their model has", async () => {
      // Arrange
      const context = setup({ staff: [aStaffMember({ effort: 'max' })] });
      context.runtime.controls = {
        ...context.runtime.controls,
        efforts: [{ id: 'low', name: 'Low' }],
      };

      // Act
      const { runtime, journal } = await startedFrom(context);

      // Assert
      expect({
        closed: runtime.lastSession.closed,
        failure: journal.get('task-1')!.failure,
      }).toEqual({
        closed: true,
        failure: {
          reason: 'model',
          message: 'The effort "max" is not available for this model. Choose another: Low.',
        },
      });
    });

    it('does not change the mode when it is already the current one', async () => {
      const { runtime } = await started();

      expect(runtime.lastSession.modes).toEqual([]);
    });

    it("starts the first prompt with the notebook, the kept scripts, the tools for scripts, then the spec's index, and later prompts with none", async () => {
      // Arrange
      const { runtime, runner } = await started({
        opening: {
          notebook: '[Notebook]\n\n',
          scripts: '[Kept scripts]\n\n',
          tools: '[Tools for scripts]\n\n',
          spec: '[Floor spec]\n\n',
        },
      });
      runtime.lastSession.finishTurn();
      await flush();

      // Act
      void runner.send('task-1', 'Also update the docs');
      await flush();

      // Assert
      expect(runtime.lastSession.prompts).toEqual([
        '[Notebook]\n\n[Kept scripts]\n\n[Tools for scripts]\n\n[Floor spec]\n\nFix the bug',
        'Also update the docs',
      ]);
    });

    it('sends follow-up messages in a new turn', async () => {
      const { runtime, runner, journal } = await started();
      runtime.lastSession.finishTurn();
      await flush();

      void runner.send('task-1', 'Also update the docs');
      await flush();

      expect(runtime.lastSession.prompts).toEqual(['Fix the bug', 'Also update the docs']);
      expect(journal.get('task-1')!.turns).toBe(2);
    });

    it('starts a later scheduled run with the line that it is run n of a repeating task, and no other message', async () => {
      // Arrange
      const { runtime, runner, journal } = await started();
      runtime.lastSession.finishTurn();
      await flush();
      journal.save({
        ...journal.get('task-1')!,
        repeat: {
          instruction: 'Check the inbox',
          everySeconds: 3600,
          paused: false,
          runs: 3,
          quietRuns: 0,
        },
      });

      // Act
      void runner.send('task-1', '[Scheduled run 3] Check the inbox');
      await flush();
      runtime.lastSession.finishTurn();
      await flush();
      void runner.send('task-1', 'Look again');
      await flush();

      // Assert
      expect(runtime.lastSession.prompts.slice(1)).toEqual([
        '[This is run 3 of a repeating task: work you did by hand in an earlier run comes again. If it gives the same answer every time, script it.]\n\n[Scheduled run 3] Check the inbox',
        'Look again',
      ]);
    });

    it('starts a one-off task’s message, and a repeating task’s first run, with no repeat line', async () => {
      // Arrange
      const { runtime, runner, journal } = await started();
      runtime.lastSession.finishTurn();
      await flush();

      // Act
      void runner.send('task-1', '[Scheduled run 3] Check the inbox');
      await flush();
      runtime.lastSession.finishTurn();
      await flush();
      journal.save({
        ...journal.get('task-1')!,
        repeat: {
          instruction: 'Check the inbox',
          everySeconds: 3600,
          paused: false,
          runs: 1,
          quietRuns: 0,
        },
      });
      void runner.send('task-1', '[Scheduled run 1] Check the inbox');
      await flush();

      // Assert
      expect(runtime.lastSession.prompts.slice(1)).toEqual([
        '[Scheduled run 3] Check the inbox',
        '[Scheduled run 1] Check the inbox',
      ]);
    });

    it('sends queued messages together once the turn ends', async () => {
      const { runtime, journal } = await started();
      journal.save({ ...journal.get('task-1')!, queuedMessages: ['one', 'two'] });

      runtime.lastSession.finishTurn();
      await flush();

      const during = journal.get('task-1')!;
      runtime.lastSession.finishTurn();
      await flush();

      expect(runtime.lastSession.prompts).toEqual(['Fix the bug', 'one\n\ntwo']);
      expect(during).toEqual(expect.objectContaining({ status: 'working', queuedMessages: [] }));
      expect(journal.get('task-1')!.status).toBe('idle');
    });

    it('keeps the careful pin of an event round through the queued messages that carry it on, and keeps it when the turn ends for good', async () => {
      // Arrange
      const { runtime, journal } = await started();
      journal.save({ ...journal.get('task-1')!, eventRound: true, queuedMessages: ['one'] });

      // Act
      runtime.lastSession.finishTurn();
      await flush();
      const carrying = journal.get('task-1')!.eventRound;
      runtime.lastSession.finishTurn();
      await flush();

      // Assert
      expect({ carrying, after: journal.get('task-1')!.eventRound }).toEqual({
        carrying: true,
        after: true,
      });
    });

    it('notes an unusual stop reason', async () => {
      const { runtime, journal } = await started();

      runtime.lastSession.finishTurn('max_tokens');
      await flush();

      expect((await transcriptOf(journal)).at(-1)).toEqual(
        expect.objectContaining({ kind: 'notice', text: 'office:stop-max-tokens' }),
      );
    });

    it('auto-approves what the run mode allows and asks for the rest', async () => {
      const { runtime, journal, permissions } = await started({
        tasks: [aTask({ runMode: 'plan' })],
      });
      const options = [
        { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
        { id: 'no', name: 'Reject', kind: 'reject_once' as const },
      ];

      const read = await runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'Read a file',
        toolKind: 'read',
        options,
      });
      const executing = runtime.lastSession.requestPermission({
        id: 'p2',
        title: 'Run tests',
        toolKind: 'execute',
        options,
      });
      await flush();
      const waiting = journal.get('task-1')!;
      permissions.answer('task-1', cardOf(journal), 'no');
      const decision = await executing;

      expect(read).toEqual({ outcome: 'selected', optionId: 'ok' });
      expect(waiting.status).toBe('waiting');
      expect(waiting.pendingPermission).toEqual(
        expect.objectContaining({ id: 'permission-2', title: 'Run tests' }),
      );
      expect(decision).toEqual({ outcome: 'selected', optionId: 'no' });
      expect(journal.get('task-1')!.status).toBe('working');
      expect((await transcriptOf(journal)).filter((e) => e.kind === 'permission')).toEqual([
        {
          kind: 'permission',
          id: 'entry-2',
          title: 'Read a file',
          outcome: 'auto-allowed',
          optionName: 'Allow',
          at: TEST_NOW,
        },
        {
          kind: 'permission',
          id: 'entry-3',
          title: 'Run tests',
          outcome: 'denied',
          optionName: 'Reject',
          at: TEST_NOW,
        },
      ]);
    });

    it('stops a running turn: cancels the session and any raised hand', async () => {
      const { runtime, runner, journal } = await started();
      const decision = runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'Run',
        toolKind: 'execute',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();

      await runner.stop('task-1');
      await flush();

      expect(await decision).toEqual({ outcome: 'cancelled' });
      expect(runtime.lastSession.cancelled).toBe(1);
      expect(journal.get('task-1')!.status).toBe('stopped');
      expect(runner.hasSession('task-1')).toBe(true);
    });

    describe('attachments', () => {
      const shot = { name: 'shot.png', mediaType: 'image/png', data: 'aGk=' };
      const notes = { name: 'notes.txt', mediaType: 'text/plain', data: 'aGk=' };

      async function startedWith(acceptsImages: boolean, stageFails = false) {
        const context = setup();
        context.runtime.acceptsImages = acceptsImages;
        if (stageFails) context.attachments.failOn('stage');
        await context.attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [shot, notes]);
        await context.journal.load();
        void context.runner.start('task-1', { kind: 'first' });
        await flush();
        return context;
      }

      it('sends images inline and puts other files in the task’s folder, naming each in one line', async () => {
        // Act
        const { runtime, attachments, journal } = await startedWith(true);

        // Assert
        expect({
          contents: runtime.lastSession.contents[0],
          staged: attachments.staged,
          entry: (await transcriptOf(journal))[0],
        }).toEqual({
          contents: [
            {
              type: 'text',
              text: 'Fix the bug\n\n[Attached to this message, in order: {image 1} shot.png; {file 1} notes.txt (at .cubo/attachments/notes.txt).]',
            },
            { type: 'image', mimeType: 'image/png', data: 'aGk=' },
          ],
          staged: [{ folder: '/work/orders-api', names: ['notes.txt'] }],
          entry: expect.objectContaining({
            kind: 'user',
            text: 'Fix the bug',
            attachments: [
              { name: 'shot.png', kind: 'image' },
              { name: 'notes.txt', kind: 'file' },
            ],
          }),
        });
      });

      it('puts images in the folder too when the agent takes none', async () => {
        // Act
        const { runtime, attachments } = await startedWith(false);

        // Assert
        expect({
          blocks: runtime.lastSession.contents[0]!.length,
          staged: attachments.staged[0]!.names,
        }).toEqual({
          blocks: 1,
          staged: ['shot.png', 'notes.txt'],
        });
      });

      it('says so when the files cannot be put in the folder, and still sends the message', async () => {
        // Act
        const { runtime, journal } = await startedWith(false, true);

        // Assert
        expect({
          prompt: runtime.lastSession.prompts[0],
          notice: (await transcriptOf(journal)).find((entry) => entry.kind === 'notice'),
        }).toEqual({
          prompt:
            'Fix the bug\n\n[Attached to this message, in order: {image 1} shot.png; {file 1} notes.txt.]',
          notice: expect.objectContaining({ text: 'Could not save the attachments: disk full' }),
        });
      });

      it('forgets the attachments of a task that closes', async () => {
        // Arrange
        const { runner, journal, attachments } = setup({ tasks: [aTask({ status: 'idle' })] });
        await attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [shot]);
        await journal.load();

        // Act
        await runner.close('task-1');

        // Assert
        expect(attachments.keptFor({ floorId: 'floor-1', taskId: 'task-1' })).toEqual([]);
      });
    });

    describe('interrupt', () => {
      it('cancels what the person does now and leaves the task idle with them, saying so', async () => {
        // Arrange
        const { runtime, runner, journal } = await started();

        // Act
        const [, failure] = await runner.interrupt('task-1');
        await flush();

        // Assert
        expect({
          failure,
          cancelled: runtime.lastSession.cancelled,
          status: journal.get('task-1')!.status,
          session: runner.hasSession('task-1'),
          last: (await transcriptOf(journal)).at(-1),
        }).toEqual({
          failure: undefined,
          cancelled: 1,
          status: 'idle',
          session: true,
          last: expect.objectContaining({
            kind: 'notice',
            severity: 'info',
            text: 'office:turn-interrupted',
          }),
        });
      });

      it('steers: the message goes at once in a new turn, marked as added while the agent worked', async () => {
        // Arrange
        const { runtime, runner, journal } = await started();

        // Act
        await runner.interrupt('task-1', 'Use the other API');
        await flush();

        // Assert
        expect({
          prompts: runtime.lastSession.prompts,
          status: journal.get('task-1')!.status,
          said: (await transcriptOf(journal))
            .filter((entry) => entry.kind === 'user')
            .map((entry) => entry.text),
        }).toEqual({
          prompts: ['Fix the bug', `${STEER_PREFIX} Use the other API`],
          status: 'working',
          said: ['Fix the bug', 'Use the other API'],
        });
      });

      it('keeps the careful pin of an event round through a steer', async () => {
        // Arrange
        const { runner, journal } = await started();
        journal.save({ ...journal.get('task-1')!, eventRound: true });

        // Act
        await runner.interrupt('task-1', 'Use the other API');
        await flush();

        // Assert
        expect(journal.get('task-1')!.eventRound).toBe(true);
      });

      it('stops instead when a stop comes during the interrupt', async () => {
        // Arrange
        const { runtime, runner, journal } = await started();
        runtime.lastSession.holdCancel = true;

        // Act
        await runner.interrupt('task-1');
        await runner.stop('task-1');
        runtime.lastSession.finishTurn('cancelled');
        await flush();

        // Assert
        expect(journal.get('task-1')!.status).toBe('stopped');
      });

      const RULE = {
        kind: 'instruction' as const,
        title: 'Tests first',
        text: 'Write the test first.',
      };

      /** A harness that compacts with `/compact`. */
      const COMPACTS = {
        agentName: 'Agent',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        commands: [{ name: 'compact' }],
        probedAt: TEST_NOW,
      };

      /** Holds the next turn where the task already shows working and its prompt has not gone to the agent. */
      function holdBeforeThePrompt(attachments: InMemoryAttachmentStore) {
        const taken = attachments.take.bind(attachments);
        let send = () => {};
        vi.spyOn(attachments, 'take').mockImplementationOnce(
          (place) =>
            new Promise((resolve) => {
              send = () => resolve(taken(place));
            }),
        );
        return () => send();
      }

      /** A second turn held before its prompt, on an agent that drops a prompt cancelled before the turn starts. */
      async function heldBeforeThePrompt(options: Parameters<typeof setup>[0] = {}) {
        const context = await started(options);
        context.runtime.lastSession.finishTurn();
        await flush();
        context.runtime.lastSession.startsLate = true;
        const send = holdBeforeThePrompt(context.attachments);
        void context.runner.send('task-1', 'Carry on');
        return { ...context, send };
      }

      /** Sends `text` and lets its turn run to the end. */
      async function sendAndFinish(
        context: Awaited<ReturnType<typeof started>>,
        text: string,
      ): Promise<void> {
        void context.runner.send('task-1', text);
        await flush();
        context.runtime.lastSession.finishTurn();
        await flush();
      }

      it('keeps a message interrupted before its prompt went out, and its attachments, for the next prompt', async () => {
        // Arrange
        const context = await started();
        const { runtime, runner, journal, attachments } = context;
        runtime.lastSession.finishTurn();
        await flush();
        runtime.lastSession.startsLate = true;
        await attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [
          { name: 'screen.png', mediaType: 'image/png', data: 'AAAA' },
        ]);
        const send = holdBeforeThePrompt(attachments);
        void runner.send('task-1', 'Carry on');

        // Act
        await runner.interrupt('task-1');
        send();
        await flush();
        const before = {
          status: journal.get('task-1')!.status,
          interrupted: journal.get('task-1')!.turnInterrupted,
          running: runtime.lastSession.turnRunning,
        };
        await sendAndFinish(context, 'Also this');

        // Assert
        const last = runtime.lastSession.received.at(-1)!;
        expect({
          before,
          received: runtime.lastSession.received.length,
          order: last.indexOf('Carry on') < last.indexOf('Also this'),
          images: runtime.lastSession.contents.at(-1)!.filter((block) => block.type === 'image'),
          legend: last.includes('screen.png'),
        }).toEqual({
          before: { status: 'idle', interrupted: true, running: false },
          received: 2,
          order: true,
          images: [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }],
          legend: true,
        });
      });

      it('keeps a message steered over before its prompt went out, ahead of the steer', async () => {
        // Arrange
        const { runtime, runner, send } = await heldBeforeThePrompt();

        // Act
        await runner.interrupt('task-1', 'Use the other API');
        send();
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect(runtime.lastSession.received.slice(1)).toEqual([
          `Carry on\n\n${STEER_PREFIX} Use the other API`,
        ]);
      });

      it('keeps both steers when two interrupts come before the prompt', async () => {
        // Arrange
        const { runtime, runner, send } = await heldBeforeThePrompt();

        // Act
        await runner.interrupt('task-1', 'Use the other API');
        await runner.interrupt('task-1', 'And add a test');
        send();
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect(runtime.lastSession.received.slice(1)).toEqual([
          `Carry on\n\n${STEER_PREFIX} Use the other API\n\nAnd add a test`,
        ]);
      });

      it('loses nothing and repeats nothing when the next turn is interrupted before its prompt too', async () => {
        // Arrange
        const context = await heldBeforeThePrompt();
        const { runtime, runner, attachments, send } = context;
        await runner.interrupt('task-1');
        send();
        await flush();
        const sendSecond = holdBeforeThePrompt(attachments);
        void runner.send('task-1', 'Also this');

        // Act
        await runner.interrupt('task-1');
        sendSecond();
        await flush();
        await sendAndFinish(context, 'And that');
        await sendAndFinish(context, 'Last');

        // Assert
        expect(runtime.lastSession.received.slice(1)).toEqual([
          `${KEPT_NOTE}Carry on\n\nAlso this\n\nAnd that`,
          'Last',
        ]);
      });

      /** A kept message, then a second turn whose prompt the harness answers with `failure`. */
      async function failedAfterHolding(failure: string | TurnFailure) {
        const context = await heldBeforeThePrompt();
        const { runtime, runner, send } = context;
        await runner.interrupt('task-1');
        send();
        await flush();
        void runner.send('task-1', 'Also this');
        await flush();
        runtime.lastSession.failTurn(failure);
        await flush();
        void runner.start('task-1', { kind: 'message', text: 'Again' });
        await flush();
        const notices = (await transcriptOf(context.journal)).flatMap((entry) =>
          entry.kind === 'notice' ? [entry.text] : [],
        );
        return {
          carried: runtime.lastSession.prompts.at(-1)!.includes('Carry on'),
          told: notices.includes('office:kept-message-dropped'),
        };
      }

      it('keeps the message when the next prompt is not accepted for want of a sign-in', async () => {
        // Act
        const outcome = await failedAfterHolding(
          new HarnessAuthenticationFailure('claude-code', 'Sign in'),
        );

        // Assert
        expect(outcome).toEqual({ carried: true, told: false });
      });

      it('drops the kept message after any other failure, so it never goes twice, and says so', async () => {
        // Act
        const outcome = await failedAfterHolding('The agent failed');

        // Assert
        expect(outcome).toEqual({ carried: false, told: true });
      });

      it('gives an opening turn’s text, rules and preamble to the next prompt', async () => {
        // Arrange
        const context = setup({
          opening: { notebook: 'NOTEBOOK\n', scripts: 'SCRIPTS\n', spec: 'SPEC\n' },
          rules: { forPlace: () => [RULE] },
        });
        const send = holdBeforeThePrompt(context.attachments);
        await startedFrom(context);
        const { runtime, runner } = context;
        runtime.lastSession.startsLate = true;
        runtime.lastSession.preamble = 'PREAMBLE\n';

        // Act
        await runner.interrupt('task-1');
        send();
        await flush();
        await sendAndFinish(context, 'Also this');

        // Assert
        const [only, ...more] = runtime.lastSession.received;
        expect({
          more,
          parts: ['PREAMBLE', 'NOTEBOOK', 'SCRIPTS', 'SPEC', RULE.text, 'Fix the bug', 'Also this']
            .map((part) => only!.indexOf(part))
            .every((at, index, all) => at >= 0 && (index === 0 || at > all[index - 1]!)),
        }).toEqual({ more: [], parts: true });
      });

      it('keeps a rewind recap interrupted before its prompt went out', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ status: 'idle', recap: 'RECAP\n' })] });
        await context.journal.load();
        const { runtime, runner, journal, attachments } = context;
        const send = holdBeforeThePrompt(attachments);
        void runner.start('task-1', { kind: 'message', text: 'Carry on' });
        await flush();
        runtime.lastSession.startsLate = true;

        // Act
        await runner.interrupt('task-1');
        send();
        await flush();
        await sendAndFinish(context, 'Also this');

        // Assert
        expect({
          received: runtime.lastSession.received.length,
          recap: runtime.lastSession.received[0]!.startsWith(`${KEPT_NOTE}RECAP\n`),
          carried: runtime.lastSession.received[0]!.includes('Carry on'),
          left: journal.get('task-1')!.recap,
        }).toEqual({ received: 1, recap: true, carried: true, left: undefined });
      });

      it('keeps a message when the interrupt comes while the office compacts before it', async () => {
        // Arrange
        const context = await started({
          compacting: true,
          harness: aHarness({ probe: COMPACTS }),
          settings: {
            compaction: {
              betweenTurns: { enabled: true, tokens: 150_000 },
              midTurn: { enabled: false, tokens: 200_000 },
            },
          },
        });
        const { runtime, runner, journal } = context;
        runtime.lastSession.emit({ type: 'usage', usage: { used: 190_000, size: 200_000 } });
        runtime.lastSession.finishTurn();
        await flush();
        runtime.lastSession.startsLate = true;
        void runner.send('task-1', 'Carry on');
        await flush();

        // Act
        await runner.interrupt('task-1');
        await flush();
        const status = journal.get('task-1')!.status;
        runtime.lastSession.startsLate = false;
        void runner.send('task-1', 'Also this');
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect({ status, received: runtime.lastSession.received.slice(1) }).toEqual({
          status: 'idle',
          received: ['/compact', `${KEPT_NOTE}Carry on\n\nAlso this`],
        });
      });

      it('stops a turn stopped before its prompt went out, and keeps the message for when the task goes on', async () => {
        // Arrange
        const { runtime, runner, journal, send } = await heldBeforeThePrompt();

        // Act
        await runner.stop('task-1');
        send();
        await flush();
        const stopped = journal.get('task-1')!.status;
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect({ stopped, received: runtime.lastSession.received.slice(1) }).toEqual({
          stopped: 'stopped',
          received: [`${KEPT_NOTE}Carry on\n\nGo on`],
        });
      });

      it('sends nothing again after an interrupt of a turn that started', async () => {
        // Arrange
        const context = await started();
        const { runtime, runner } = context;

        // Act
        await runner.interrupt('task-1');
        await flush();
        await sendAndFinish(context, 'Also this');

        // Assert
        expect(runtime.lastSession.received).toEqual(['Fix the bug', 'Also this']);
      });

      it('prompts no closed session when the task is dismissed before its prompt went out', async () => {
        // Arrange
        const { runtime, runner, journal, send } = await heldBeforeThePrompt();

        // Act
        await runner.dismiss('task-1');
        send();
        await flush();

        // Assert
        expect({
          prompts: runtime.lastSession.prompts,
          status: journal.get('task-1')!.status,
        }).toEqual({ prompts: ['Fix the bug'], status: 'closed' });
      });

      it('drops the kept message when the session is forgotten, as a rewind or a fresh start does', async () => {
        // Arrange
        const context = await heldBeforeThePrompt();
        const { runtime, runner, send } = context;
        await runner.interrupt('task-1');
        send();
        await flush();

        // Act
        await runner.rewriting('task-1', (forget) => forget());
        void runner.start('task-1', { kind: 'message', text: 'Anew' });
        await flush();

        // Assert
        expect(runtime.lastSession.prompts.at(-1)).not.toContain('Carry on');
      });

      it('marks a kept message as overtaken by what comes after it', async () => {
        // Arrange
        const { runtime, runner, send } = await heldBeforeThePrompt();
        await runner.stop('task-1');
        send();
        await flush();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'just list them' });
        await flush();

        // Assert
        expect(runtime.lastSession.prompts.at(-1)).toBe(`${KEPT_NOTE}Carry on\n\njust list them`);
      });

      it('keeps the message and the steer when a stop follows the steer before the prompt', async () => {
        // Arrange
        const { runtime, runner, journal, send } = await heldBeforeThePrompt();
        await runner.interrupt('task-1', 'Use the other API');
        await runner.stop('task-1');
        send();
        await flush();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();

        // Assert
        expect({
          prompt: runtime.lastSession.prompts.at(-1),
          said: (await transcriptOf(journal))
            .flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []))
            .slice(1),
        }).toEqual({
          prompt: `${KEPT_NOTE}Carry on\n\n${STEER_PREFIX} Use the other API\n\nGo on`,
          said: ['Carry on', 'Use the other API', 'Go on'],
        });
      });

      it('numbers and places a new attachment after a kept one of the same name', async () => {
        // Arrange
        const context = await started();
        const { runtime, runner, attachments } = context;
        const report = { name: 'report.csv', mediaType: 'text/csv', data: 'aGk=' };
        runtime.lastSession.finishTurn();
        await flush();
        await attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [report]);
        const send = holdBeforeThePrompt(attachments);
        void runner.send('task-1', 'Read {file 1}');
        await runner.interrupt('task-1');
        send();
        await flush();
        await attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [report]);

        // Act
        await sendAndFinish(context, 'Now {file 1}');

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        expect({
          staged: attachments.staged.at(-1)!.names,
          now: prompt.slice(prompt.indexOf('Now ')),
        }).toEqual({
          staged: ['report.csv', 'report.csv'],
          now: 'Now {file 2}\n\n[Attached to this message, in order: {file 2} report.csv (at .cubo/attachments/report.csv).]',
        });
      });

      it('keeps a rewind recap on the task until it is sent, and says it once', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ status: 'idle', recap: 'RECAP\n' })] });
        await context.journal.load();
        const { runtime, runner, journal, attachments } = context;
        const send = holdBeforeThePrompt(attachments);
        void runner.start('task-1', { kind: 'message', text: 'Carry on' });
        await flush();
        await runner.stop('task-1');
        send();
        await flush();
        const held = journal.get('task-1')!.recap;
        runtime.supportsResume = false;
        await runner.recycle('staff-1');

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect({
          held,
          said: runtime.lastSession.prompts.at(-1)!.split('RECAP').length - 1,
          left: journal.get('task-1')!.recap,
        }).toEqual({ held: 'RECAP\n', said: 1, left: undefined });
      });

      it('gives the next person only the user’s message and attachments, not the last one’s opening', async () => {
        // Arrange
        const context = setup({
          opening: { notebook: 'NOTEBOOK\n', scripts: 'SCRIPTS\n', spec: 'SPEC\n' },
          rules: { forPlace: () => [RULE] },
        });
        await context.attachments.keep({ floorId: 'floor-1', taskId: 'task-1' }, [
          { name: 'screen.png', mediaType: 'image/png', data: 'AAAA' },
        ]);
        const send = holdBeforeThePrompt(context.attachments);
        await startedFrom(context);
        const { runtime, runner } = context;
        await runner.interrupt('task-1');
        send();
        await flush();

        // Act
        const { harnessId } = context.journal.get('task-1')!;
        await runner.handOver('task-1', { id: 'qa', harnessId });
        await flush();

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        const kept = prompt.slice(0, prompt.indexOf('NOTEBOOK'));
        expect({
          sessions: runtime.sessions.length,
          notebooks: prompt.split('NOTEBOOK').length - 1,
          rules: prompt.split(RULE.text).length - 1,
          attached: kept.includes('screen.png'),
          images: runtime.lastSession.contents.at(-1)!.filter((block) => block.type === 'image'),
        }).toEqual({
          sessions: 2,
          notebooks: 1,
          rules: 1,
          attached: true,
          images: [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }],
        });
      });

      it('gives the next person nothing of a kept turn that held no word of the user’s', async () => {
        // Arrange
        const context = setup({ rules: { forPlace: () => [RULE] } });
        const send = holdBeforeThePrompt(context.attachments);
        await startedFrom(context);
        const { runtime, runner, journal } = context;
        await runner.interrupt('task-1');
        send();
        await flush();

        // Act
        const { harnessId } = journal.get('task-1')!;
        await runner.handOver('task-1', { id: 'qa', harnessId });
        await flush();

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        expect({
          rules: prompt.split(RULE.text).length - 1,
          marked: prompt.includes(KEPT_NOTE),
        }).toEqual({ rules: 1, marked: false });
      });

      /** A .csv file sent with a message. */
      const csv = (name: string) => ({ name, mediaType: 'text/csv', data: 'aGk=' });
      const PLACE = { floorId: 'floor-1', taskId: 'task-1' };

      /** A steer with a file, then a stop, before the prompt of a message that had a file too. */
      async function steeredAndStopped() {
        const context = await started();
        const { runtime, runner, attachments } = context;
        runtime.lastSession.finishTurn();
        await flush();
        runtime.lastSession.startsLate = true;
        await attachments.keep(PLACE, [csv('a.csv')]);
        // The turn takes its files at once, and is held before it goes on: the steer's arrive after.
        const take = attachments.take.bind(attachments);
        let send = () => {};
        vi.spyOn(attachments, 'take').mockImplementationOnce(async (place) => {
          const taken = await take(place);
          await new Promise<void>((resolve) => (send = resolve));
          return taken;
        });
        void runner.send('task-1', 'Carry on');
        await flush();
        await attachments.keep(PLACE, [csv('b.csv')]);
        await runner.interrupt('task-1', 'Use {file 1} instead');
        await runner.stop('task-1');
        return { ...context, send: () => send() };
      }

      it('numbers a kept steer’s files after the kept ones, in the prompt and the transcript', async () => {
        // Arrange
        const { runtime, runner, journal, attachments, send } = await steeredAndStopped();
        send();
        await flush();
        await attachments.keep(PLACE, [csv('c.csv')]);

        // Act
        void runner.start('task-1', { kind: 'message', text: 'And {file 1}' });
        await flush();

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        const entries = await transcriptOf(journal);
        expect({
          steer: prompt.includes(
            `${STEER_PREFIX} Use {file 2} instead\n\n[Attached to this message, in order: {file 2} b.csv (at .cubo/attachments/b.csv).]`,
          ),
          next: prompt.endsWith(
            'And {file 3}\n\n[Attached to this message, in order: {file 3} c.csv (at .cubo/attachments/c.csv).]',
          ),
          said: entries.flatMap((entry) =>
            entry.kind === 'user' && entry.text === 'Use {file 1} instead'
              ? [entry.attachments]
              : [],
          ),
        }).toEqual({ steer: true, next: true, said: [[{ name: 'b.csv', kind: 'file' }]] });
      });

      it('keeps what is steered while a kept steer’s files are placed, and prompts the next message', async () => {
        // Arrange
        const { runtime, runner, journal, attachments, send } = await steeredAndStopped();
        const stage = attachments.stage.bind(attachments);
        let place = () => {};
        vi.spyOn(attachments, 'stage')
          .mockImplementationOnce(stage)
          .mockImplementationOnce(
            (folder, files) =>
              new Promise((resolve) => {
                place = () => resolve(stage(folder, files));
              }),
          );
        send();
        await flush();
        await runner.interrupt('task-1', 'And add a test');
        await runner.interrupt('task-1');
        place();
        await flush();
        runtime.lastSession.startsLate = false;

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        const order = [`${STEER_PREFIX} Use`, `${STEER_PREFIX} And add a test`, 'Go on'].map(
          (part) => prompt.indexOf(part),
        );
        expect({
          prompts: runtime.lastSession.prompts.length,
          inOrder: order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1]!)),
          said: (await transcriptOf(journal))
            .flatMap((entry) => (entry.kind === 'user' ? [entry.text] : []))
            .slice(1),
        }).toEqual({
          prompts: 2,
          inOrder: true,
          said: ['Carry on', 'Use {file 1} instead', 'And add a test', 'Go on'],
        });
      });

      it('places nothing of a steer whose task was dismissed before it could be kept', async () => {
        // Arrange
        const { runtime, runner, journal, attachments } = await started();
        runtime.lastSession.finishTurn();
        await flush();
        // The turn takes its files at once, and is held before it goes on: the steer's arrive after.
        const take = attachments.take.bind(attachments);
        let send = () => {};
        vi.spyOn(attachments, 'take').mockImplementationOnce(async (place) => {
          const taken = await take(place);
          await new Promise<void>((resolve) => (send = resolve));
          return taken;
        });
        void runner.send('task-1', 'Carry on');
        await flush();
        await runner.interrupt('task-1', 'Use {file 1} instead');
        await runner.stop('task-1');
        await runner.dismiss('task-1');
        await attachments.keep(PLACE, [csv('b.csv')]);

        // Act
        send();
        await flush();

        // Assert
        expect({
          staged: attachments.staged,
          status: journal.get('task-1')!.status,
          prompts: runtime.lastSession.prompts,
        }).toEqual({ staged: [], status: 'closed', prompts: ['Fix the bug'] });
      });

      it('places nothing of a turn whose task was dismissed while its prompt was put together', async () => {
        // Arrange
        const { runtime, runner, journal, attachments } = await started();
        runtime.lastSession.finishTurn();
        await flush();
        await attachments.keep(PLACE, [csv('a.csv')]);
        const take = attachments.take.bind(attachments);
        let send = () => {};
        vi.spyOn(attachments, 'take').mockImplementationOnce(async (place) => {
          const taken = await take(place);
          await new Promise<void>((resolve) => (send = resolve));
          return taken;
        });
        void runner.send('task-1', 'Carry on');
        await flush();

        // Act
        await runner.dismiss('task-1');
        send();
        await flush();

        // Assert
        expect({
          staged: attachments.staged,
          status: journal.get('task-1')!.status,
          prompts: runtime.lastSession.prompts,
        }).toEqual({ staged: [], status: 'closed', prompts: ['Fix the bug'] });
      });

      it('places nothing of a kept steer whose task was dismissed while its files were taken', async () => {
        // Arrange
        const { runtime, runner, journal, attachments, send } = await steeredAndStopped();
        const take = attachments.take.bind(attachments);
        let hand = () => {};
        vi.spyOn(attachments, 'take').mockImplementationOnce(async (place) => {
          const taken = await take(place);
          await new Promise<void>((resolve) => (hand = resolve));
          return taken;
        });
        send();
        await flush();
        const placed = attachments.staged.length;

        // Act
        await runner.dismiss('task-1');
        hand();
        await flush();

        // Assert
        expect({
          stagedAfter: attachments.staged.slice(placed),
          status: journal.get('task-1')!.status,
          prompts: runtime.lastSession.prompts,
        }).toEqual({ stagedAfter: [], status: 'closed', prompts: ['Fix the bug'] });
      });

      it('keeps nothing of a task dismissed while a kept steer’s files were placed', async () => {
        // Arrange
        const { runtime, runner, journal, attachments, send } = await steeredAndStopped();
        const stage = attachments.stage.bind(attachments);
        let place = () => {};
        vi.spyOn(attachments, 'stage')
          .mockImplementationOnce(stage)
          .mockImplementationOnce(
            (folder, files) =>
              new Promise((resolve) => {
                place = () => resolve(stage(folder, files));
              }),
          );
        send();
        await flush();

        // Act
        await runner.dismiss('task-1');
        place();
        await flush();

        // Assert
        expect({
          status: journal.get('task-1')!.status,
          prompts: runtime.lastSession.prompts,
        }).toEqual({ status: 'closed', prompts: ['Fix the bug'] });
      });

      it('keeps the older and the newer message, in order, when a sign-in is wanted', async () => {
        // Arrange
        const { runtime, runner, send } = await heldBeforeThePrompt();
        await runner.interrupt('task-1');
        send();
        await flush();
        void runner.send('task-1', 'Also this');
        await flush();
        runtime.lastSession.failTurn(new HarnessAuthenticationFailure('claude-code', 'Sign in'));
        await flush();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Again' });
        await flush();

        // Assert
        expect(runtime.lastSession.prompts.at(-1)).toBe(
          `${KEPT_NOTE}Carry on\n\nAlso this\n\nAgain`,
        );
      });

      it('keeps a message not accepted for want of a sign-in, with nothing kept before it', async () => {
        // Arrange
        const { runtime, runner } = await started();
        runtime.lastSession.finishTurn();
        await flush();
        void runner.send('task-1', 'Carry on');
        await flush();
        runtime.lastSession.failTurn(new HarnessAuthenticationFailure('claude-code', 'Sign in'));
        await flush();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Again' });
        await flush();

        // Assert
        expect(runtime.lastSession.prompts.at(-1)).toBe(`${KEPT_NOTE}Carry on\n\nAgain`);
      });

      /** A turn in which the agent does `activity`, then asks for a sign-in; the prompt of the turn after it. */
      async function afterSignInAskedPartway(activity: AgentActivity) {
        const context = await started();
        const { runtime, runner } = context;
        runtime.lastSession.finishTurn();
        await flush();
        void runner.send('task-1', 'Carry on');
        await flush();
        runtime.lastSession.emit(activity);
        runtime.lastSession.failTurn(new HarnessAuthenticationFailure('claude-code', 'Sign in'));
        await flush();
        void runner.start('task-1', { kind: 'message', text: 'Again' });
        await flush();
        return runtime.lastSession.prompts.at(-1);
      }

      it.each<[string, AgentActivity]>([
        ['text', { type: 'message', role: 'agent', text: 'Looking' }],
        ['a thought', { type: 'message', role: 'thought', text: 'Hmm' }],
        ['a tool call', { type: 'tool', toolCallId: 'call-1', status: 'completed' }],
        ['a plan', { type: 'plan', items: [] }],
      ])('sends no message again once the agent answered it with %s', async (_, activity) => {
        // Act
        const prompt = await afterSignInAskedPartway(activity);

        // Assert
        expect(prompt).toBe('Again');
      });

      it.each<[string, AgentActivity]>([
        ['its usage', { type: 'usage', usage: { used: 10, size: 200_000 } }],
        ['the message echoed back', { type: 'message', role: 'user', text: 'Carry on' }],
      ])('keeps the message when all the agent reported was %s', async (_, activity) => {
        // Act
        const prompt = await afterSignInAskedPartway(activity);

        // Assert
        expect(prompt).toBe(`${KEPT_NOTE}Carry on\n\nAgain`);
      });

      it('asks for nothing to be sent again when the agent answered a held message before the sign-in', async () => {
        // Arrange
        const { runtime, runner, journal, send } = await heldBeforeThePrompt();
        await runner.interrupt('task-1');
        send();
        await flush();
        runtime.lastSession.startsLate = false;
        void runner.send('task-1', 'Also this');
        await flush();

        // Act
        runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'Looking' });
        runtime.lastSession.failTurn(new HarnessAuthenticationFailure('claude-code', 'Sign in'));
        await flush();
        void runner.start('task-1', { kind: 'message', text: 'Again' });
        await flush();

        // Assert
        expect({
          prompt: runtime.lastSession.prompts.at(-1),
          told: (await noticesOf(journal)).includes('office:kept-message-dropped'),
        }).toEqual({ prompt: 'Again', told: false });
      });

      it('says the recap again, in a new session, after the turn that carried it failed', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ status: 'idle', recap: 'RECAP\n' })] });
        await context.journal.load();
        const { runtime, runner, journal } = context;
        void runner.start('task-1', { kind: 'message', text: 'Carry on' });
        await flush();
        runtime.lastSession.failTurn('The agent failed');
        await flush();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Assert
        expect({
          resumed: runtime.lastSession.resumed,
          said: runtime.lastSession.prompts.at(-1)!.split('RECAP').length - 1,
          left: journal.get('task-1')!.recap,
          notices: await noticesOf(journal),
        }).toEqual({
          resumed: false,
          said: 1,
          left: undefined,
          notices: expect.not.arrayContaining(['office:session-not-resumed']),
        });
      });

      it('renumbers the person’s message alone, not the rules, the notebook, the recap or the brief', async () => {
        // Arrange
        const context = setup({
          opening: { notebook: 'NOTEBOOK {file 1}\n', scripts: '', spec: '' },
          rules: { forPlace: () => [{ ...RULE, text: 'RULE {file 1}' }] },
          tasks: [aTask({ status: 'idle', prompt: 'BRIEF {file 1}' })],
        });
        await context.journal.load();
        const { runtime, runner, journal, attachments } = context;
        runtime.supportsResume = false;
        await attachments.keep(PLACE, [csv('a.csv')]);
        const send = holdBeforeThePrompt(attachments);
        void runner.start('task-1', { kind: 'message', text: 'Read {file 1}' });
        await flush();
        await runner.stop('task-1');
        send();
        await flush();
        journal.save({ ...journal.get('task-1')!, recap: 'RECAP {file 1}\n' });
        await runner.recycle('staff-1');
        await attachments.keep(PLACE, [csv('c.csv')]);

        // Act
        void runner.start('task-1', { kind: 'message', text: 'Now {file 1}' });
        await flush();

        // Assert
        const prompt = runtime.lastSession.prompts.at(-1)!;
        const next = prompt.slice(prompt.lastIndexOf('NOTEBOOK'));
        expect({
          shifted: ['NOTEBOOK', 'RULE', 'RECAP', 'BRIEF'].filter((word) =>
            prompt.includes(`${word} {file 2}`),
          ),
          recap: next.includes('RECAP {file 1}'),
          brief: next.includes('BRIEF {file 1}'),
          now: next.includes('Now {file 2}'),
        }).toEqual({ shifted: [], recap: true, brief: true, now: true });
      });

      /** A kept turn, then a turn that fails: what the notices say of it. */
      async function toldAfterDropping(context: Awaited<ReturnType<typeof started>>) {
        const { runner, runtime, journal } = context;
        void runner.send('task-1', 'Also this');
        await flush();
        runtime.lastSession.failTurn('The agent failed');
        await flush();
        return (await noticesOf(journal)).includes('office:kept-message-dropped');
      }

      it('asks for the task description to be sent again when a stop before the first prompt lost it', async () => {
        // Arrange
        const context = setup();
        const send = holdBeforeThePrompt(context.attachments);
        await startedFrom(context);
        const { runtime, runner, journal } = context;
        await runner.stop('task-1');
        send();
        await flush();
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();

        // Act
        runtime.lastSession.failTurn('The agent failed');
        await flush();

        // Assert
        expect({
          sessions: runtime.sessions.length,
          told: (await noticesOf(journal)).includes('office:kept-message-dropped'),
        }).toEqual({ sessions: 1, told: true });
      });

      it.each([
        ['a colleague’s brief', { parentTaskId: 'task-0' }],
        ['a task another task’s person started', { startedFrom: 'task-0' }],
        ['a task handed to an app’s lead', { startedByApp: 'app-1' }],
        ['the office’s opening of a director’s desk', { desk: true as const, prompt: DESK_TITLE }],
      ])('asks for nothing to be sent again when the lost start was %s', async (_, task) => {
        // Arrange
        const context = setup({ tasks: [aTask(task)] });
        const send = holdBeforeThePrompt(context.attachments);
        await startedFrom(context);
        await context.runner.interrupt('task-1');
        send();
        await flush();

        // Act
        const told = await toldAfterDropping(context);

        // Assert
        expect(told).toBe(false);
      });

      it.each([
        ['words of the office’s', CONTINUE_PROMPT, false, false],
        ['a file alone with words of the office’s', CONTINUE_PROMPT, true, true],
      ])(
        'tells what was dropped to be sent again only for the person’s own: %s',
        async (_, text, file, expected) => {
          // Arrange
          const context = await started();
          const { runtime, runner, attachments } = context;
          runtime.lastSession.finishTurn();
          await flush();
          runtime.lastSession.startsLate = true;
          if (file) await attachments.keep(PLACE, [csv('a.csv')]);
          const send = holdBeforeThePrompt(attachments);
          void runner.send('task-1', text);
          await runner.interrupt('task-1');
          send();
          await flush();

          // Act
          const told = await toldAfterDropping(context);

          // Assert
          expect(told).toBe(expected);
        },
      );

      it('says of a kept message only that it was sent earlier and may not have arrived', () => {
        // Assert
        expect(KEPT_NOTE).toBe(
          '[The following was sent earlier and may not have reached you. Where a later message differs, follow the later one.]\n\n',
        );
      });

      it('refuses a task that is not working', async () => {
        // Arrange
        const { runner, journal } = setup({ tasks: [aTask({ status: 'idle' })] });
        await journal.load();

        // Act
        const [, failure] = await runner.interrupt('task-1');

        // Assert
        expect(failure).toBeInstanceOf(InvalidTaskTransitionFailure);
      });
    });

    describe('stalled turns', () => {
      const later = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();

      it('carries on a turn whose agent went silent, with nothing running, in a new turn that says why', async () => {
        // Arrange
        const { clock, runtime, runner, journal } = await started();
        clock.set(later(STALL_MS));

        // Act
        await runner.carryOnStalled();
        await flush();

        // Assert
        const transcript = await transcriptOf(journal);
        expect({
          prompts: runtime.lastSession.prompts,
          status: journal.get('task-1')!.status,
          notices: transcript.flatMap((entry) => (entry.kind === 'notice' ? [entry.text] : [])),
          origin: transcript.filter((entry) => entry.kind === 'user').at(-1),
        }).toEqual({
          prompts: ['Fix the bug', `${STEER_PREFIX} ${STALLED_TURN}`],
          status: 'working',
          notices: ['office:turn-stalled', 'office:turn-interrupted'],
          origin: expect.objectContaining({ text: STALLED_TURN, from: { kind: 'office' } }),
        });
      });

      it.each([
        [
          'a turn heard from lately',
          (session: FakeAgentSession) =>
            session.emit({ type: 'message', role: 'agent', text: 'Still on it' }),
          false,
        ],
        [
          'a tool call in progress',
          (session: FakeAgentSession) =>
            session.emit({
              type: 'tool',
              toolCallId: 'call-1',
              title: 'npm test',
              status: 'in_progress',
            }),
          false,
        ],
        ['a command running in a terminal', () => undefined, true],
      ])('leaves alone %s', async (_case, act, busy) => {
        // Arrange
        const { clock, runtime, runner } = await started({ terminals: { busy: () => busy } });
        clock.set(later(STALL_MS - 1));
        act(runtime.lastSession);
        clock.set(later(STALL_MS * 2 - 2));

        // Act
        await runner.carryOnStalled();
        await flush();

        // Assert
        expect(runtime.lastSession.prompts).toEqual(['Fix the bug']);
      });

      it('does not count the silence of a finished turn against the next one still being put together', async () => {
        // Arrange
        const { clock, runtime, runner, journal, attachments } = await started();
        runtime.lastSession.finishTurn();
        await flush();
        vi.spyOn(attachments, 'take').mockImplementationOnce(() => new Promise(() => {}));
        void runner.send('task-1', 'Carry on');
        clock.set(later(STALL_MS));

        // Act
        await runner.carryOnStalled();

        // Assert
        const notices = (await transcriptOf(journal)).flatMap((entry) =>
          entry.kind === 'notice' ? [entry.text] : [],
        );
        expect(notices).toEqual([]);
      });

      it('watches again once a tool call in progress ends', async () => {
        // Arrange
        const { clock, runtime, runner } = await started();
        const tool = { type: 'tool', toolCallId: 'call-1', title: 'npm test' } as const;
        runtime.lastSession.emit({ ...tool, status: 'in_progress' });
        runtime.lastSession.emit({ ...tool, status: 'completed' });
        clock.set(later(STALL_MS));

        // Act
        await runner.carryOnStalled();
        await flush();

        // Assert
        expect(runtime.lastSession.prompts).toHaveLength(2);
      });

      it('stops a task that keeps stalling, for the user, and carries on again after a turn ends on its own', async () => {
        // Arrange
        const { clock, runtime, runner, journal } = await started();
        let elapsed = 0;
        const stall = async (times: number) => {
          for (let time = 1; time <= times; time += 1) {
            elapsed += STALL_MS;
            clock.set(later(elapsed));
            await runner.carryOnStalled();
            await flush();
          }
        };
        await stall(2);

        // Act
        await stall(1);
        const stopped = journal.get('task-1')!.status;
        void runner.start('task-1', { kind: 'message', text: 'Go on' });
        await flush();
        runtime.lastSession.finishTurn();
        await flush();
        void runner.send('task-1', 'Once more');
        await flush();
        clock.set(later(STALL_MS * 10));
        await runner.carryOnStalled();
        await flush();

        // Assert
        const notices = (await transcriptOf(journal)).flatMap((entry) =>
          entry.kind === 'notice' && entry.text.startsWith('office:turn-stalled')
            ? [entry.text]
            : [],
        );
        expect({ stopped, notices }).toEqual({
          stopped: 'stopped',
          notices: [
            'office:turn-stalled',
            'office:turn-stalled',
            'office:turn-stalled-stopped',
            'office:turn-stalled',
          ],
        });
      });
    });

    describe('recycle', () => {
      it('closes a person’s session between turns at once, and leaves other people’s alone', async () => {
        // Arrange
        const { runtime, runner } = await started();
        runtime.lastSession.finishTurn();
        await flush();

        // Act
        await runner.recycle('someone-else');
        const kept = runner.hasSession('task-1');
        await runner.recycle('staff-1');

        // Assert
        expect({
          kept,
          live: runner.hasSession('task-1'),
          closed: runtime.lastSession.closed,
        }).toEqual({
          kept: true,
          live: false,
          closed: true,
        });
      });

      it('closes a working session once its turn ends, and the next message opens a new one', async () => {
        // Arrange
        const { runtime, runner, journal } = await started();
        const first = runtime.lastSession;

        // Act
        await runner.recycle('staff-1');
        const during = { live: runner.hasSession('task-1'), closed: first.closed };
        first.finishTurn();
        await flush();
        const after = {
          live: runner.hasSession('task-1'),
          closed: first.closed,
          status: journal.get('task-1')!.status,
        };

        // Assert
        expect({ during, after }).toEqual({
          during: { live: true, closed: false },
          after: { live: false, closed: true, status: 'idle' },
        });
      });

      it.each([
        ['stopped', async (runner: TaskRunner) => runner.stop('task-1')],
        ['interrupted', async (runner: TaskRunner) => runner.interrupt('task-1')],
      ])('closes the session of a turn that was %s', async (_, end) => {
        // Arrange
        const { runtime, runner } = await started();
        await runner.recycle('staff-1');

        // Act
        await end(runner);
        await flush();

        // Assert
        expect([runner.hasSession('task-1'), runtime.lastSession.closed]).toEqual([false, true]);
      });

      it.each([
        [
          'queued',
          async (journal: TaskJournal, runtime: FakeAgentRuntime) => {
            journal.save({ ...journal.get('task-1')!, queuedMessages: ['Also the docs'] });
            runtime.lastSession.finishTurn();
          },
          'Also the docs',
        ],
        [
          'sent at once, cutting the turn short',
          async (_: TaskJournal, __: FakeAgentRuntime, runner: TaskRunner) => {
            await runner.interrupt('task-1', 'Use the other file');
          },
          '[Added while you worked] Use the other file',
        ],
      ])(
        'sends a message %s in a new session when the one under way is to be recycled',
        async (_, send, words) => {
          // Arrange
          const { runtime, runner, journal, staffer } = await started();
          const first = runtime.lastSession;
          await runner.recycle('staff-1');

          // Act
          await send(journal, runtime, runner);
          await flush();
          const second = runtime.lastSession;
          const sent = {
            old: first.prompts,
            oldClosed: first.closed,
            resumed: runtime.requests.at(-1)!.resumeSessionId,
            new: second.prompts,
            status: journal.get('task-1')!.status,
          };
          second.finishTurn();
          await flush();

          // Assert
          expect({ sent, ended: staffer.ended }).toEqual({
            sent: {
              old: ['Fix the bug'],
              oldClosed: true,
              resumed: 'session-1',
              new: [expect.stringContaining(words)],
              status: 'working',
            },
            ended: ['task-1'],
          });
        },
      );

      it('does not say a message was sent mid-turn to a new session that did not keep the conversation', async () => {
        // Arrange
        const { runtime, runner } = await started();
        runtime.supportsResume = false;
        await runner.recycle('staff-1');

        // Act
        await runner.interrupt('task-1', 'Use the other file');
        await flush();

        // Assert
        const [prompt] = runtime.lastSession.prompts;
        expect({
          brief: prompt?.includes('Fix the bug'),
          message: prompt?.includes('Use the other file'),
          saidMidTurn: prompt?.includes(STEER_PREFIX),
        }).toEqual({ brief: true, message: true, saidMidTurn: false });
      });

      it('closes the session of a change that came as the turn was ending, before the next message', async () => {
        // Arrange
        const { runtime, runner, staffer } = await started();
        const first = runtime.lastSession;
        staffer.holdEnd = true;
        first.finishTurn();
        await flush();

        // Act
        await runner.recycle('staff-1');
        staffer.finish();
        await flush();

        // Assert
        expect([first.closed, runner.hasSession('task-1')]).toEqual([true, false]);
      });

      it('closes the session of a stopped task at once', async () => {
        // Arrange
        const { runtime, runner } = await started();
        await runner.stop('task-1');
        await flush();

        // Act
        await runner.recycle('staff-1');

        // Assert
        expect([runner.hasSession('task-1'), runtime.lastSession.closed]).toEqual([false, true]);
      });
    });

    describe('a change while a session is opening', () => {
      const original = anAgentType({ instructions: 'Old rules.' });
      const edited = { ...original, instructions: 'New rules.' };

      /** A first task whose agent has not opened its session yet. */
      async function opening() {
        const context = setup({ agentType: original });
        context.runtime.holdOpen = true;
        await startedFrom(context);
        return context;
      }

      /** Lets every session asked for open. */
      async function opened(runtime: FakeAgentRuntime) {
        runtime.holdOpen = false;
        runtime.finishOpen();
        await flush();
      }

      it.each([
        [
          'agent type is edited',
          async ({ agentTypes, runner }: ReturnType<typeof setup>) => {
            await agentTypes.save(edited);
            await runner.refreshInstructions();
          },
        ],
        [
          'person is given another model',
          async ({ staff, runner }: ReturnType<typeof setup>) => {
            await staff.save(aStaffMember({ modelId: 'sonnet' }));
            await runner.recycle('staff-1');
          },
        ],
      ])('opens the session again when the %s, and prompts only that one', async (_, change) => {
        // Arrange
        const context = await opening();
        const { runtime, runner } = context;

        // Act
        await change(context);
        await opened(runtime);

        // Assert
        const [stale, current] = runtime.sessions;
        expect({
          sessions: runtime.sessions.length,
          stale: [stale!.closed, stale!.prompts.length],
          current: [current!.closed, current!.prompts.length],
          live: runner.hasSession('task-1'),
        }).toEqual({ sessions: 2, stale: [true, 0], current: [false, 1], live: true });
      });

      it('gives the new session the edited instructions', async () => {
        // Arrange
        const { agentTypes, runner, runtime } = await opening();
        await agentTypes.save(edited);
        await runner.refreshInstructions();

        // Act
        await opened(runtime);

        // Assert
        expect(
          runtime.requests.map((request) => request.instructions.includes('New rules.')),
        ).toEqual([false, true]);
      });

      it('keeps the session it opened when the change does not reach its person', async () => {
        // Arrange
        const { runner, runtime } = await opening();
        await runner.refreshInstructions();

        // Act
        await opened(runtime);

        // Assert
        expect(runtime.sessions.map((session) => [session.closed, session.prompts.length])).toEqual(
          [[false, 1]],
        );
      });

      it('keeps the session it opened when its person can no longer be read', async () => {
        // Arrange
        const { agentTypes, runner, runtime } = await opening();
        await agentTypes.remove(original.id);
        await runner.refreshInstructions();

        // Act
        await opened(runtime);

        // Assert
        expect(runtime.sessions.map((session) => [session.closed, session.prompts.length])).toEqual(
          [[false, 1]],
        );
      });

      it('opens the session again when a second edit comes while the first is checked', async () => {
        // Arrange
        const { runner, runtime, staff } = await opening();
        await runner.refreshInstructions();
        const read = staff.get.bind(staff);
        vi.spyOn(staff, 'get').mockImplementationOnce(async (id) => {
          const before = await read(id);
          await staff.save(aStaffMember({ modelId: 'sonnet' }));
          void runner.recycle('staff-1');
          return before;
        });

        // Act
        await opened(runtime);

        // Assert
        expect(runtime.sessions.map((session) => [session.closed, session.prompts.length])).toEqual(
          [
            [true, 0],
            [false, 1],
          ],
        );
      });

      it('opens no other session for a task stopped while it opened', async () => {
        // Arrange
        const { agentTypes, runner, runtime, journal } = await opening();
        await agentTypes.save(edited);
        await runner.refreshInstructions();
        await runner.stop('task-1');

        // Act
        await opened(runtime);

        // Assert
        expect({
          sessions: runtime.sessions.map((session) => [session.closed, session.prompts.length]),
          status: journal.get('task-1')!.status,
        }).toEqual({ sessions: [[true, 0]], status: 'stopped' });
      });
    });

    describe('refreshInstructions', () => {
      const typeA = anAgentType({ id: 'type-a', title: 'Type A', instructions: 'Rules of A.' });
      const typeB = anAgentType({ id: 'type-b', title: 'Type B', instructions: 'Rules of B.' });
      const rita = aStaffMember({ id: 'staff-1', name: 'Rita', agentTypeId: 'type-a' });
      const sam = aStaffMember({ id: 'staff-2', name: 'Sam', agentTypeId: 'type-b' });

      /** Two people of different types, each with a task whose turn already ended. */
      async function twoIdle(options: Parameters<typeof setup>[0] = {}) {
        const context = setup({
          agentTypes: [typeA, typeB],
          staff: [rita, sam],
          tasks: [
            aTask({ id: 'task-1', staffId: 'staff-1', agentTypeId: 'type-a' }),
            aTask({ id: 'task-2', staffId: 'staff-2', agentTypeId: 'type-b' }),
          ],
          ...options,
        });
        await context.journal.load();
        void context.runner.start('task-1', { kind: 'first' });
        await flush();
        void context.runner.start('task-2', { kind: 'first' });
        await flush();
        const [first, second] = context.runtime.sessions;
        first!.finishTurn();
        second!.finishTurn();
        await flush();
        return { ...context, first: first!, second: second! };
      }

      it('recycles only the people of a type whose instructions changed', async () => {
        // Arrange
        const { agentTypes, runner, first, second } = await twoIdle();
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });

        // Act
        await runner.refreshInstructions();

        // Assert
        expect({ first: first.closed, second: second.closed }).toEqual({
          first: true,
          second: false,
        });
      });

      it('recycles nobody when a save left the instructions as they were', async () => {
        // Arrange
        const { agentTypes, runner, first, second } = await twoIdle();
        await agentTypes.save({ ...typeA });
        await agentTypes.save({ ...typeB, builtIn: false });

        // Act
        await runner.refreshInstructions();

        // Assert
        expect({ first: first.closed, second: second.closed }).toEqual({
          first: false,
          second: false,
        });
      });

      describe('skills', () => {
        const skill: Skill = {
          id: 'tdd',
          description: 'Write tests first',
          userInvocable: false,
          text: 'The body',
          builtIn: false,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
          floors: ['floor-1'],
        };

        /** Rita (type A) on floor 1 and on floor 2, Sam (type B) on floor 1: only type A uses the skill. */
        async function withSkill(current: { skill: Skill }) {
          const context = setup({
            floors: [aFloor({ id: 'floor-1' }), aFloor({ id: 'floor-2' })],
            agentTypes: [typeA, typeB],
            staff: [
              rita,
              aStaffMember({ id: 'staff-3', floorId: 'floor-2', agentTypeId: 'type-a' }),
              sam,
            ],
            tasks: [
              aTask({ id: 'task-1', staffId: 'staff-1', agentTypeId: 'type-a' }),
              aTask({ id: 'task-2', floorId: 'floor-2', staffId: 'staff-3' }),
              aTask({ id: 'task-3', staffId: 'staff-2', agentTypeId: 'type-b' }),
            ],
            skillsFor: (agentType) => (agentType.id === 'type-a' ? [current.skill] : []),
          });
          await context.journal.load();
          for (const id of ['task-1', 'task-2', 'task-3']) {
            void context.runner.start(id, { kind: 'first' });
            await flush();
          }
          for (const session of context.runtime.sessions) session.finishTurn();
          await flush();
          return context;
        }

        it('recycles the people of the types and floors that have a skill whose description changed', async () => {
          // Arrange
          const current = { skill };
          const { runner, runtime } = await withSkill(current);
          current.skill = { ...skill, description: 'Write the failing test first' };

          // Act
          await runner.refreshInstructions();

          // Assert
          expect(runtime.sessions.map((session) => session.closed)).toEqual([true, false, false]);
        });

        it('recycles nobody when only the body of a skill changed', async () => {
          // Arrange
          const current = { skill };
          const { runner, runtime } = await withSkill(current);
          current.skill = { ...skill, text: 'A new body', updatedAt: '2026-12-25T00:00:00.000Z' };

          // Act
          await runner.refreshInstructions();

          // Assert
          expect(runtime.sessions.map((session) => session.closed)).toEqual([false, false, false]);
        });
      });

      it('does not interrupt a turn under way, and recycles its session when the turn ends', async () => {
        // Arrange
        const { agentTypes, runner, runtime } = await started({
          agentTypes: [typeA],
          staff: [rita],
          tasks: [aTask({ staffId: 'staff-1', agentTypeId: 'type-a' })],
        });
        const [working] = runtime.sessions;
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });

        // Act
        await runner.refreshInstructions();
        const during = { cancelled: working!.cancelled, closed: working!.closed };
        working!.finishTurn();
        await flush();

        // Assert
        expect({ during, closed: working!.closed, live: runner.hasSession('task-1') }).toEqual({
          during: { cancelled: 0, closed: false },
          closed: true,
          live: false,
        });
      });

      it('resumes the same session with the new instructions on the next message', async () => {
        // Arrange
        const { agentTypes, runner, runtime, first } = await twoIdle();
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });
        await runner.refreshInstructions();

        // Act
        void runner.start('task-1', { kind: 'message', text: 'go on' });
        await flush();

        // Assert
        const resumed = runtime.requests.at(-1)!;
        expect({
          closed: first.closed,
          resumeSessionId: resumed.resumeSessionId,
          told: resumed.instructions.includes('New rules of A.'),
          changed: resumed.instructionsChanged,
        }).toEqual({
          closed: true,
          resumeSessionId: 'session-1',
          told: true,
          changed: true,
        });
      });

      it('says a resumed session’s instructions changed only when they differ from the last it received', async () => {
        // Arrange
        const { agentTypes, runner, runtime, journal } = await twoIdle();
        const received = runtime.requests[0]!.instructions;

        // Act
        await agentTypes.save({ ...typeA });
        await runner.recycle('staff-1');
        void runner.start('task-1', { kind: 'message', text: 'again' });
        await flush();
        const unchanged = runtime.requests.at(-1)!.instructionsChanged;
        runtime.lastSession.finishTurn();
        await flush();
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });
        await runner.refreshInstructions();
        void runner.start('task-1', { kind: 'message', text: 'and again' });
        await flush();

        // Assert
        expect({
          first: runtime.requests[0]!.instructionsChanged,
          unchanged,
          changed: runtime.requests.at(-1)!.instructionsChanged,
          stored: journal.get('task-1')!.instructionsDigest,
          storedBefore: `digest:${received}`,
        }).toEqual({
          first: undefined,
          unchanged: false,
          changed: true,
          stored: `digest:${runtime.requests.at(-1)!.instructions}`,
          storedBefore: `digest:${received}`,
        });
      });

      it('records no session-restarted notice when the resume works, and one when it does not', async () => {
        // Arrange
        const { agentTypes, runner, runtime, journal } = await twoIdle();
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });
        await runner.refreshInstructions();
        runtime.supportsResume = false;

        // Act
        void runner.start('task-1', { kind: 'message', text: 'go on' });
        await flush();

        // Assert
        expect(await transcriptOf(journal)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ kind: 'notice', text: 'office:session-not-resumed' }),
          ]),
        );
      });

      it('leaves a session open whose instructions it cannot compose now', async () => {
        // Arrange
        const { agentTypes, runner, first } = await twoIdle();
        await agentTypes.remove('type-a');

        // Act
        await runner.refreshInstructions();

        // Assert
        expect({ closed: first.closed, live: runner.hasSession('task-1') }).toEqual({
          closed: false,
          live: true,
        });
      });

      it('leaves alone a session that closed while its instructions were read', async () => {
        // Arrange
        const { agentTypes, runner, first } = await twoIdle();
        const close = vi.spyOn(first, 'close');
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });

        // Act
        const refreshing = runner.refreshInstructions();
        await runner.recycle('staff-1');
        await refreshing;

        // Assert
        expect(close).toHaveBeenCalledTimes(1);
      });

      it('closes a session once when instructions are refreshed twice at the same time', async () => {
        // Arrange
        const { agentTypes, runner, first } = await twoIdle();
        const close = vi.spyOn(first, 'close');
        await agentTypes.save({ ...typeA, instructions: 'New rules of A.' });

        // Act
        await Promise.all([runner.refreshInstructions(), runner.refreshInstructions()]);

        // Assert
        expect(close).toHaveBeenCalledTimes(1);
      });
    });

    it('restarts a stopped task on its live session with a continue prompt', async () => {
      const { runtime, runner, journal } = await started();
      await runner.stop('task-1');
      await flush();

      void runner.start('task-1', { kind: 'continue' });
      await flush();

      expect(runtime.sessions).toHaveLength(1);
      expect(runtime.lastSession.prompts).toEqual(['Fix the bug', CONTINUE_PROMPT]);
      expect(journal.get('task-1')!.status).toBe('working');
    });

    it('resumes the saved session after the office restarted', async () => {
      const { runtime, journal } = await started({
        tasks: [aTask({ status: 'stopped', sessionId: 'old-session' })],
      });

      expect(runtime.requests[0]!.resumeSessionId).toBe('old-session');
      expect(runtime.lastSession.id).toBe('old-session');
      expect((await transcriptOf(journal)).some((e) => e.kind === 'notice')).toBe(false);
    });

    it('forgets the context size of a session that starts over, and keeps its compactions', async () => {
      // Arrange
      const compactions = [
        { at: TEST_NOW, reason: 'between-turns', before: 160_000, after: 30_000 },
      ] as const;
      const context = setup({
        tasks: [
          aTask({
            status: 'stopped',
            sessionId: 'old-session',
            usage: { used: 160_000, size: 200_000 },
            compactions,
          }),
        ],
      });
      context.runtime.supportsResume = false;
      await context.journal.load();

      // Act
      void context.runner.start('task-1', { kind: 'message', text: 'and add tests' });
      await flush();

      // Assert
      expect({
        usage: context.journal.get('task-1')!.usage,
        compactions: context.journal.get('task-1')!.compactions,
      }).toEqual({
        usage: undefined,
        compactions,
      });
    });

    it('starts over with the original prompt and says so when the harness cannot resume', async () => {
      const context = setup({ tasks: [aTask({ status: 'stopped', sessionId: 'old-session' })] });
      context.runtime.supportsResume = false;
      await context.journal.load();

      void context.runner.start('task-1', { kind: 'message', text: 'and add tests' });
      await flush();

      expect(context.runtime.lastSession.prompts).toEqual(['Fix the bug\n\nand add tests']);
      expect(await transcriptOf(context.journal)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'notice', text: 'office:session-not-resumed' }),
        ]),
      );
    });

    it('closes a finished task and its session', async () => {
      const { runtime, runner, journal } = await started();
      runtime.lastSession.finishTurn();
      await flush();

      await runner.close('task-1');

      expect(journal.get('task-1')!.status).toBe('closed');
      expect(runtime.lastSession.closed).toBe(true);
    });

    it('hands an idle task over: its session closes and it waits for a free person of the next type', async () => {
      // Arrange
      const { runtime, runner, journal, staffer } = await started();
      runtime.lastSession.finishTurn();
      await flush();
      staffer.assignTo = undefined;

      // Act
      const result = await runner.handOver('task-1', { id: 'tester', harnessId: 'claude-code' });

      // Assert
      expect({
        result,
        closed: runtime.lastSession.closed,
        live: runner.hasSession('task-1'),
        task: journal.get('task-1'),
        staffed: staffer.staffed,
      }).toEqual({
        result: [undefined, undefined],
        closed: true,
        live: false,
        task: expect.not.objectContaining({ staffId: expect.anything() }),
        staffed: ['task-1'],
      });
      expect(journal.get('task-1')).toMatchObject({ status: 'queued', agentTypeId: 'tester' });
    });

    it('hands a task over to a type on any harness on the office’s harness', async () => {
      // Arrange
      const { runtime, runner, journal, staffer } = await started({
        settings: { officeHarnessId: 'office-h' },
      });
      runtime.lastSession.finishTurn();
      await flush();
      staffer.assignTo = undefined;

      // Act
      await runner.handOver('task-1', { id: 'tester' });

      // Assert
      expect(journal.get('task-1')).toMatchObject({ agentTypeId: 'tester', harnessId: 'office-h' });
    });

    it('hands over no task that is working', async () => {
      // Arrange
      const { runner } = await started();

      // Act
      const [, failure] = await runner.handOver('task-1', {
        id: 'tester',
        harnessId: 'claude-code',
      });

      // Assert
      expect(failure).toEqual(new InvalidTaskTransitionFailure('task-1', 'working', 'hand over'));
    });

    it('dismisses a working task at once: the turn is cancelled and how it ends is ignored', async () => {
      // Arrange
      const { runtime, runner, journal } = await started();

      // Act
      await runner.dismiss('task-1');
      await flush();

      // Assert
      expect({
        status: journal.get('task-1')!.status,
        cancelled: runtime.lastSession.cancelled,
        closed: runtime.lastSession.closed,
      }).toEqual({ status: 'closed', cancelled: 1, closed: true });
    });

    it('dismisses a task still opening its session, which is closed once it opens', async () => {
      // Arrange
      const context = setup();
      await context.journal.load();
      void context.runner.start('task-1', { kind: 'first' });

      // Act
      await context.runner.dismiss('task-1');
      await flush();

      // Assert
      expect({
        status: context.journal.get('task-1')!.status,
        closed: context.runtime.lastSession.closed,
      }).toEqual({
        status: 'closed',
        closed: true,
      });
    });

    it('starts no turn for a task dismissed while its run mode is set', async () => {
      // Arrange
      const context = setup({ tasks: [aTask({ runMode: 'plan' })] });
      await context.journal.load();
      const setMode = FakeAgentSession.prototype.setMode;
      vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
        this: FakeAgentSession,
        modeId,
      ) {
        await context.runner.dismiss('task-1');
        return setMode.call(this, modeId);
      });

      // Act
      await context.runner.start('task-1', { kind: 'first' });
      await flush();

      // Assert
      expect({
        status: context.journal.get('task-1')!.status,
        prompts: context.runtime.lastSession.prompts,
        closed: context.runtime.lastSession.closed,
      }).toEqual({ status: 'closed', prompts: [], closed: true });
    });

    it.each([
      ['stopped', (runner: TaskRunner) => runner.stop('task-1')],
      ['stopped by the office shutting down', (runner: TaskRunner) => runner.shutdown()],
    ])(
      'starts no turn for a task %s while its run mode is set, and closes its session',
      async (_, stopIt) => {
        // Arrange
        const context = setup({ tasks: [aTask({ runMode: 'plan' })] });
        await context.journal.load();
        const setMode = FakeAgentSession.prototype.setMode;
        vi.spyOn(FakeAgentSession.prototype, 'setMode').mockImplementation(async function (
          this: FakeAgentSession,
          modeId,
        ) {
          await stopIt(context.runner);
          return setMode.call(this, modeId);
        });

        // Act
        const result = await context.runner.start('task-1', { kind: 'first' });
        await flush();

        // Assert
        expect({
          ok: result[1] === undefined,
          status: context.journal.get('task-1')!.status,
          prompts: context.runtime.lastSession.prompts,
          closed: context.runtime.lastSession.closed,
        }).toEqual({ ok: true, status: 'stopped', prompts: [], closed: true });
      },
    );

    it('dismisses a task at rest and leaves a closed one as it is', async () => {
      // Arrange
      const context = setup({
        tasks: [aTask({ status: 'idle' }), aTask({ id: 'task-2', status: 'closed' })],
      });
      await context.journal.load();

      // Act
      await context.runner.dismiss('task-1');
      await context.runner.dismiss('task-2');

      // Assert
      expect(context.journal.all().map((t) => t.status)).toEqual(['closed', 'closed']);
    });

    it.each([
      ['dismissed', (runner: TaskRunner) => runner.dismiss('task-1')],
      ['closed', (runner: TaskRunner) => runner.close('task-1').then(() => undefined)],
    ])(
      'drops the checkpoints of a task %s while its checkpoint was taken only once the take finished',
      async (_, closeIt) => {
        // Arrange
        const checkpoints = new FakeCheckpoints();
        checkpoints.holding = true;
        const takenAtDrop: number[] = [];
        const drop = checkpoints.drop.bind(checkpoints);
        checkpoints.drop = async (place) => {
          takenAtDrop.push(checkpoints.taken.length);
          await drop(place);
        };
        const { journal, runner, runtime } = setup({ checkpoints });
        await journal.load();
        const turn = runner.start('task-1', { kind: 'first' });
        await flush();
        runtime.lastSession.finishTurn();
        await flush();

        // Act
        let finished = false;
        const closing = closeIt(runner).then(() => {
          finished = true;
        });
        await flush();
        const finishedWhileTaking = finished;
        checkpoints.release();
        await closing;
        await turn;

        // Assert
        expect({ finishedWhileTaking, takenAtDrop, status: journal.get('task-1')!.status }).toEqual(
          { finishedWhileTaking: false, takenAtDrop: [1], status: 'closed' },
        );
      },
    );

    it('changes the run mode and model of a live session', async () => {
      const { runtime, runner, journal } = await started();

      await runner.setRunMode('task-1', 'plan');
      await runner.setModel('task-1', 'sonnet');

      expect(runtime.lastSession.modes).toEqual(['plan']);
      expect(runtime.lastSession.models).toEqual(['sonnet']);
      expect(journal.get('task-1')).toEqual(
        expect.objectContaining({
          runMode: 'plan',
          controls: expect.objectContaining({ currentModelId: 'sonnet' }),
        }),
      );
    });

    it("changes the effort of a live session, and a model change brings that model's efforts", async () => {
      // Arrange
      const { runtime, runner, journal } = await started();

      // Act
      await runner.setEffort('task-1', 'high');
      const afterEffort = journal.get('task-1')!.controls;
      runtime.lastSession.controls = {
        ...runtime.lastSession.controls,
        efforts: [{ id: 'low', name: 'Low' }],
        currentEffortId: 'low',
      };
      await runner.setModel('task-1', 'sonnet');

      // Assert
      expect({
        efforts: runtime.lastSession.efforts,
        afterEffort: afterEffort?.currentEffortId,
        afterModel: journal.get('task-1')!.controls,
      }).toEqual({
        efforts: ['high'],
        afterEffort: 'high',
        afterModel: expect.objectContaining({
          currentModelId: 'sonnet',
          efforts: [{ id: 'low', name: 'Low' }],
          currentEffortId: 'low',
        }),
      });
    });

    it('keeps the run mode when there is no live session', async () => {
      const context = setup();
      await context.journal.load();

      await context.runner.setRunMode('task-1', 'yolo');
      await context.runner.setModel('task-1', 'sonnet');
      await context.runner.setEffort('task-1', 'high');

      expect(context.journal.get('task-1')!.runMode).toBe('yolo');
    });
  });

  describe('scheduling', () => {
    it('starts queued tasks while fewer people work than the limit, oldest first, several per person', async () => {
      // Arrange
      const staff = [
        aStaffMember({ id: 's1' }),
        aStaffMember({ id: 's2' }),
        aStaffMember({ id: 's3' }),
      ];
      const tasks = [
        aTask({ id: 'a', staffId: 's1', createdAt: '2026-12-11T10:00:01.000Z' }),
        aTask({ id: 'b', staffId: 's1', createdAt: '2026-12-11T10:00:02.000Z' }),
        aTask({ id: 'c', staffId: 's2', createdAt: '2026-12-11T10:00:03.000Z' }),
        aTask({ id: 'd', staffId: 's3', createdAt: '2026-12-11T10:00:04.000Z' }),
      ];
      const { journal, runner } = setup({ staff, tasks, settings: { maxWorking: 2 } });
      await journal.load();

      // Act
      runner.pump();
      await flush();

      // Assert
      expect(journal.all().map((t) => [t.id, t.status])).toEqual([
        ['a', 'working'],
        ['b', 'working'],
        ['c', 'working'],
        ['d', 'queued'],
      ]);
    });

    it('staffs a task that waits for the first free one of its type, then starts it', async () => {
      // Arrange
      const { journal, runner, staffer } = setup({ tasks: [aTask({ staffId: undefined })] });
      await journal.load();

      // Act
      runner.pump();
      await flush();

      // Assert
      expect({ staffed: staffer.staffed, task: journal.get('task-1') }).toEqual({
        staffed: ['task-1'],
        task: expect.objectContaining({ staffId: 'staff-1', status: 'working' }),
      });
    });

    it('holds a place under the limit while it staffs a waiting task', async () => {
      // Arrange
      const tasks = [
        aTask({ id: 'waiting', staffId: undefined, createdAt: '2026-12-11T10:00:01.000Z' }),
        aTask({ id: 'next', staffId: 's2', createdAt: '2026-12-11T10:00:02.000Z' }),
      ];
      const { journal, runner, staffer } = setup({ tasks, settings: { maxWorking: 1 } });
      staffer.hold = true;
      await journal.load();

      // Act
      runner.pump();
      runner.pump();
      await flush();
      const whileStaffing = journal.get('next')!.status;
      staffer.finish();
      await flush();

      // Assert
      expect({
        whileStaffing,
        staffed: staffer.staffed,
        waiting: journal.get('waiting')!.status,
      }).toEqual({
        whileStaffing: 'queued',
        staffed: ['waiting'],
        waiting: 'working',
      });
    });

    it('tries a task it could not staff again only once the office changes', async () => {
      // Arrange
      const { journal, runner, staffer } = setup({ tasks: [aTask({ staffId: undefined })] });
      staffer.assignTo = undefined;
      await journal.load();

      // Act
      runner.pump();
      await flush();
      const triesBeforeChange = staffer.staffed.length;
      runner.pump();
      await flush();

      // Assert
      expect({
        triesBeforeChange,
        tries: staffer.staffed.length,
        status: journal.get('task-1')!.status,
      }).toEqual({
        triesBeforeChange: 1,
        tries: 2,
        status: 'queued',
      });
    });

    it('starts the task made next first, the latest made next before the others, ahead of held messages', async () => {
      // Arrange
      const staff = ['s1', 's2', 's3', 's4', 's5'].map((id) => aStaffMember({ id }));
      const tasks = [
        aTask({
          id: 'held',
          staffId: 's5',
          status: 'stopped',
          sessionId: 'old',
          queuedMessages: ['go on'],
        }),
        aTask({ id: 'oldest', staffId: 's1', createdAt: '2026-12-11T10:00:01.000Z' }),
        aTask({ id: 'next-before', staffId: 's2', prioritisedAt: '2026-12-11T10:05:00.000Z' }),
        aTask({ id: 'next', staffId: 's3', prioritisedAt: '2026-12-11T10:06:00.000Z' }),
        aTask({ id: 'newest', staffId: 's4', createdAt: '2026-12-11T10:00:09.000Z' }),
      ];
      const { journal, runner } = setup({ staff, tasks, settings: { maxWorking: 1 } });
      await journal.load();

      // Act
      runner.pump();
      await flush();

      // Assert
      expect(journal.all().map((t) => [t.id, t.status])).toEqual([
        ['held', 'stopped'],
        ['oldest', 'queued'],
        ['next-before', 'queued'],
        ['next', 'working'],
        ['newest', 'queued'],
      ]);
    });

    it('sends messages held at the limit once there is room, the longest waiting first', async () => {
      // Arrange
      const staff = ['staff-1', 'staff-2', 'staff-3'].map((id) => aStaffMember({ id }));
      const held = { status: 'stopped' as const, sessionId: 'old' };
      const tasks = [
        aTask({ id: 'task-1' }),
        aTask({
          id: 'task-2',
          staffId: 'staff-2',
          ...held,
          queuedMessages: ['first'],
          updatedAt: '2026-12-11T09:00:00.000Z',
        }),
        aTask({
          id: 'task-3',
          staffId: 'staff-3',
          ...held,
          queuedMessages: ['third'],
          updatedAt: '2026-12-11T12:00:00.000Z',
        }),
      ];
      const { journal, runner, runtime } = await started({
        staff,
        tasks,
        settings: { maxWorking: 1 },
      });
      runtime.sessions[0]!.finishTurn();
      await flush();

      // Act
      journal.save({
        ...journal.get('task-1')!,
        queuedMessages: ['later'],
        updatedAt: '2026-12-11T11:00:00.000Z',
      });
      runner.pump();
      await flush();
      const whileAtLimit = journal.get('task-1')!.status;
      runtime.sessions[1]!.finishTurn();
      await flush();

      // Assert
      expect({
        whileAtLimit,
        statuses: journal.all().map((t) => [t.id, t.status, t.queuedMessages]),
        prompts: runtime.sessions.map((session) => session.prompts.at(-1)),
      }).toEqual({
        whileAtLimit: 'idle',
        statuses: [
          ['task-1', 'working', []],
          ['task-2', 'idle', []],
          ['task-3', 'stopped', ['third']],
        ],
        prompts: ['later', 'first'],
      });
    });

    it('starts the next queued task when a turn ends', async () => {
      const tasks = [
        aTask({ id: 'task-1' }),
        aTask({ id: 'task-2', createdAt: '2026-12-11T10:00:09.000Z' }),
      ];
      const { journal, runner, runtime } = await started({ tasks, settings: { maxWorking: 1 } });
      runner.pump();
      await flush();

      runtime.sessions[0]!.finishTurn();
      await flush();

      expect(journal.get('task-2')!.status).toBe('working');
    });

    it('stops a queued task without starting it', async () => {
      const { journal, runner, runtime } = setup();
      await journal.load();

      await runner.stop('task-1');

      expect(journal.get('task-1')!.status).toBe('stopped');
      expect(runtime.requests).toEqual([]);
    });

    it('stops a task that is still starting and closes its session once it opens', async () => {
      const { journal, runner, runtime } = setup();
      await journal.load();

      const starting = runner.start('task-1', { kind: 'first' });
      await runner.stop('task-1');
      await starting;

      expect(journal.get('task-1')!.status).toBe('stopped');
      expect(runtime.lastSession.closed).toBe(true);
      expect(runtime.lastSession.prompts).toEqual([]);
    });

    it('stops what the rule reviewer checks of a task stopped before its turn', async () => {
      // Arrange
      const { journal, runner, permissions } = setup();
      await journal.load();
      const abort = vi.spyOn(permissions, 'abortChecks');
      const starting = runner.start('task-1', { kind: 'first' });

      // Act
      await runner.stop('task-1');
      await starting;

      // Assert
      expect(abort).toHaveBeenCalledWith('task-1');
    });

    it('stops every active task on shutdown and closes sessions', async () => {
      const { journal, runner, runtime } = await started();

      await runner.shutdown();

      expect(journal.get('task-1')!.status).toBe('stopped');
      expect(runtime.lastSession.closed).toBe(true);
    });

    it.each([
      ['stopped', { status: 'stopped' as const, sessionId: 'old' }],
      ['idle', { status: 'idle' as const, sessionId: 'old' }],
    ])(
      'keeps the message held for a %s task when a turn ends after shutdown, starting nothing',
      async (_, held) => {
        // Arrange
        const staff = ['staff-1', 'staff-2'].map((id) => aStaffMember({ id }));
        const tasks = [
          aTask({ id: 'task-1' }),
          aTask({ id: 'task-2', staffId: 'staff-2', ...held, queuedMessages: ['go on'] }),
        ];
        const { journal, runner, runtime } = await started({
          staff,
          tasks,
          settings: { maxWorking: 1 },
        });

        // Act
        await runner.shutdown();
        runtime.sessions[0]!.finishTurn('cancelled');
        await flush();

        // Assert
        // `sessions: 1` is task-1's own session: no new session was opened for task-2.
        expect({
          task2: [journal.get('task-2')!.status, journal.get('task-2')!.queuedMessages],
          sessions: runtime.sessions.length,
        }).toEqual({ task2: [held.status, ['go on']], sessions: 1 });
      },
    );

    it('starts nothing when a task is staffed after shutdown, keeping the queue and the held message', async () => {
      // Arrange
      const staff = ['staff-1', 'staff-2'].map((id) => aStaffMember({ id }));
      const tasks = [
        // Made next, so staffing it holds the only place ahead of the held message.
        aTask({ id: 'waiting', staffId: undefined, prioritisedAt: '2026-12-11T10:00:01.000Z' }),
        aTask({
          id: 'held',
          staffId: 'staff-2',
          status: 'stopped',
          sessionId: 'old',
          queuedMessages: ['go on'],
        }),
      ];
      const { journal, runner, runtime, staffer } = setup({
        staff,
        tasks,
        settings: { maxWorking: 1 },
      });
      staffer.hold = true;
      await journal.load();
      runner.pump();
      await flush();

      // Act
      await runner.shutdown();
      staffer.finish();
      await flush();

      // Assert
      expect({
        staffed: staffer.staffed,
        waiting: journal.get('waiting')!.status,
        held: [journal.get('held')!.status, journal.get('held')!.queuedMessages],
        sessions: runtime.sessions.length,
      }).toEqual({
        staffed: ['waiting'],
        waiting: 'queued',
        held: ['stopped', ['go on']],
        sessions: 0,
      });
    });

    it('lets a turn that ends after shutdown stopped it leave the task stopped', async () => {
      // Arrange
      const { journal, runner, runtime } = setup();
      await journal.load();
      const turn = runner.start('task-1', { kind: 'first' });
      await flush();
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on('unhandledRejection', onUnhandled);

      // Act
      try {
        await runner.shutdown();
        runtime.lastSession.finishTurn('end_turn');
        await turn.catch((error: unknown) => unhandled.push(error));
        await flush();
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }

      // Assert
      expect({
        status: journal.get('task-1')!.status,
        closed: runtime.lastSession.closed,
        unhandled,
      }).toEqual({
        status: 'stopped',
        closed: true,
        unhandled: [],
      });
    });

    const followUps = [
      [
        'a queued message',
        async (journal: TaskJournal, runtime: FakeAgentRuntime) => {
          journal.save({ ...journal.get('task-1')!, queuedMessages: ['Also the docs'] });
          runtime.lastSession.finishTurn();
        },
      ],
      [
        'a steer',
        async (_: TaskJournal, __: FakeAgentRuntime, runner: TaskRunner) => {
          await runner.interrupt('task-1', 'Use the other file');
        },
      ],
    ] as const;
    const enders = [
      ['the office shut down', (runner: TaskRunner) => runner.shutdown(), 'idle'],
      ['the person stopped the task', (runner: TaskRunner) => runner.stop('task-1'), 'stopped'],
    ] as const;
    it.each(
      followUps.flatMap(([followUp, endTurn]) =>
        enders.map(([ender, end, status]) => ({ followUp, endTurn, ender, end, status })),
      ),
    )(
      'starts no turn for $followUp when $ender while the turn’s checkpoint was kept',
      async ({ endTurn, end, status }) => {
        // Arrange
        const checkpoints = new FakeCheckpoints();
        checkpoints.holding = true;
        const { journal, runner, runtime, staffer } = setup({ checkpoints });
        await journal.load();
        const turn = runner.start('task-1', { kind: 'first' });
        await flush();
        await endTurn(journal, runtime, runner);
        await flush();
        const unhandled: unknown[] = [];
        const onUnhandled = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);

        // Act
        try {
          const ending = end(runner);
          await flush();
          checkpoints.release();
          await ending;
          await turn.catch((error: unknown) => unhandled.push(error));
          await flush();
        } finally {
          process.off('unhandledRejection', onUnhandled);
        }

        // Assert
        expect({
          prompts: runtime.lastSession.prompts,
          status: journal.get('task-1')!.status,
          ended: staffer.ended,
          unhandled,
        }).toEqual({
          prompts: ['Fix the bug'],
          status,
          ended: [],
          unhandled: [],
        });
      },
    );

    // Stopping clears the queue, so a stopped task's queue fills only once a message starts it again; the old turn, whose
    // checkpoint is still kept, must leave that queue to the new turn in the same session.
    it('leaves the queue of a task stopped and started again while the turn’s checkpoint was kept to its new turn', async () => {
      // Arrange
      const checkpoints = new FakeCheckpoints();
      checkpoints.holding = true;
      const { journal, runner, runtime, staffer } = setup({ checkpoints });
      await journal.load();
      const turn = runner.start('task-1', { kind: 'first' });
      await flush();
      runtime.lastSession.finishTurn();
      await flush();
      await runner.stop('task-1');
      const restarted = runner.start('task-1', { kind: 'message', text: 'Try again' });
      await flush();
      journal.save({ ...journal.get('task-1')!, queuedMessages: ['Also the docs'] });

      // Act
      checkpoints.release();
      await turn;
      await flush();
      const whileRestarted = {
        prompts: runtime.lastSession.prompts.length,
        queued: journal.get('task-1')!.queuedMessages,
      };
      checkpoints.holding = false;
      runtime.lastSession.finishTurn();
      await flush();
      runtime.lastSession.finishTurn();
      await restarted;

      // Assert
      expect({
        whileRestarted,
        lastPrompt: runtime.lastSession.prompts.at(-1),
        prompts: runtime.lastSession.prompts.length,
        ended: staffer.ended,
      }).toEqual({
        whileRestarted: { prompts: 2, queued: ['Also the docs'] },
        lastPrompt: expect.stringContaining('Also the docs'),
        prompts: 3,
        ended: ['task-1'],
      });
    });

    it.each([
      ['its person changed', (runner: TaskRunner) => runner.recycle('staff-1'), ['task-1']],
      [
        'it is rewound',
        (runner: TaskRunner) => runner.rewriting('task-1', (forget) => forget()),
        ['task-1', 'task-1'],
      ],
    ])(
      'sends a queued message in a new session when %s while the turn’s checkpoint was kept',
      async (_, closeIt, ended) => {
        // Arrange
        const checkpoints = new FakeCheckpoints();
        checkpoints.holding = true;
        const { journal, runner, runtime, staffer } = setup({ checkpoints });
        await journal.load();
        const turn = runner.start('task-1', { kind: 'first' });
        await flush();
        journal.save({ ...journal.get('task-1')!, queuedMessages: ['Also the docs'] });
        runtime.lastSession.finishTurn();
        await flush();
        const session = runtime.lastSession;

        // Act
        const changing = closeIt(runner);
        checkpoints.release();
        await changing;
        await flush();
        const whileSent = journal.get('task-1')!.status;
        checkpoints.holding = false;
        runtime.lastSession.finishTurn();
        await turn;
        await flush();

        // Assert
        expect({
          prompts: session.prompts,
          closed: session.closed,
          newSession: runtime.lastSession !== session,
          newPrompt: runtime.lastSession.prompts.at(-1),
          queued: journal.get('task-1')!.queuedMessages,
          whileSent,
          status: journal.get('task-1')!.status,
          newTurnRunning: runtime.lastSession.turnRunning,
          ended: staffer.ended,
        }).toEqual({
          prompts: ['Fix the bug'],
          closed: true,
          newSession: true,
          newPrompt: expect.stringContaining('Also the docs'),
          queued: [],
          whileSent: 'working',
          status: 'idle',
          newTurnRunning: false,
          ended,
        });
      },
    );

    it('leaves a task that failed while its turn ran failed when the turn ends cancelled', async () => {
      // Arrange
      const { journal, runner, runtime } = setup();
      await journal.load();
      const turn = runner.start('task-1', { kind: 'first' });
      await flush();
      const unhandled: unknown[] = [];

      // Act
      journal.save({ ...journal.get('task-1')!, status: 'failed' });
      runtime.lastSession.finishTurn('cancelled');
      await turn.catch((error: unknown) => unhandled.push(error));
      await flush();

      // Assert
      expect({ status: journal.get('task-1')!.status, unhandled }).toEqual({
        status: 'failed',
        unhandled: [],
      });
    });

    it('waits on shutdown for a task still opening its session, and closes that session', async () => {
      // Arrange
      let release = () => {};
      const harnessFolders: HarnessFolders = {
        sync: () => new Promise<void>((resolve) => (release = resolve)),
      };
      const { journal, runner, runtime } = setup({ harnessFolders });
      await journal.load();
      void runner.start('task-1', { kind: 'first' });
      await flush();

      // Act
      let shutDown = false;
      const shutdown = runner.shutdown().then(() => (shutDown = true));
      await flush();
      const beforeOpened = shutDown;
      release();
      await shutdown;

      // Assert
      expect({
        beforeOpened,
        status: journal.get('task-1')!.status,
        closed: runtime.lastSession.closed,
        prompts: runtime.lastSession.prompts,
      }).toEqual({ beforeOpened: false, status: 'stopped', closed: true, prompts: [] });
    });

    it('opens no session for a task started once the runner shut down', async () => {
      // Arrange
      const syncs: string[] = [];
      const harnessFolders: HarnessFolders = {
        sync: async (floorId) => {
          syncs.push(floorId);
        },
      };
      const { journal, runner, runtime } = setup({
        tasks: [aTask({ status: 'idle' })],
        harnessFolders,
      });
      await journal.load();
      await runner.shutdown();

      // Act
      const result = await runner.start('task-1', { kind: 'message', text: 'One more thing' });

      // Assert
      expect({
        result,
        status: journal.get('task-1')!.status,
        requests: runtime.requests,
        syncs,
      }).toEqual({
        result: [undefined, new InvalidTaskTransitionFailure('task-1', 'idle', 'start')],
        status: 'idle',
        requests: [],
        syncs: [],
      });
    });
  });

  describe('error handling', () => {
    it('fails the task with the authentication reason when the harness needs a sign-in', async () => {
      const context = setup();
      context.runtime.nextFailure = new HarnessAuthenticationFailure(
        'harness-1',
        'Run claude /login',
      );
      await context.journal.load();

      await context.runner.start('task-1', { kind: 'first' });

      expect(context.journal.get('task-1')).toEqual(
        expect.objectContaining({
          status: 'failed',
          failure: { reason: 'authentication', message: 'Run claude /login' },
        }),
      );
    });

    it('fails with the connection reason when the harness cannot start', async () => {
      const context = setup();
      context.runtime.nextFailure = new HarnessUnavailableFailure(
        'harness-1',
        'spawn gemini ENOENT',
      );
      await context.journal.load();

      await context.runner.start('task-1', { kind: 'first' });

      expect(context.journal.get('task-1')!.failure).toEqual({
        reason: 'connection',
        message: 'spawn gemini ENOENT',
      });
    });

    it('fails with a description when the task context is gone', async () => {
      const context = setup({ staff: [] });
      await context.journal.load();

      await context.runner.start('task-1', { kind: 'first' });

      expect(context.journal.get('task-1')!.failure).toEqual({
        reason: 'connection',
        message: 'The person this task was given to has left the office.',
      });
    });

    it('fails the turn and closes the session when the prompt fails', async () => {
      const { runtime, journal, runner } = await started();

      runtime.lastSession.failTurn('Internal error');
      await flush();

      expect(journal.get('task-1')!.failure).toEqual({ reason: 'turn', message: 'Internal error' });
      expect(runtime.lastSession.closed).toBe(true);
      expect(runner.hasSession('task-1')).toBe(false);
    });

    it('fails with the authentication reason when the sign-in ran out and the prompt asks for one', async () => {
      // Arrange
      const { runtime, journal } = await started();

      // Act
      runtime.lastSession.failTurn(
        new HarnessAuthenticationFailure('harness-1', 'Authentication required'),
      );
      await flush();

      // Assert
      expect(journal.get('task-1')!.failure).toEqual({
        reason: 'authentication',
        message: 'Authentication required',
      });
    });

    it('keeps the controls when the agent refuses a mode or model change', async () => {
      const { runtime, runner, journal } = await started();
      runtime.lastSession.requestFailure = new AgentRequestFailure('Unknown mode');

      await runner.setRunMode('task-1', 'plan');
      await runner.setModel('task-1', 'sonnet');
      await runner.setEffort('task-1', 'high');

      expect(journal.get('task-1')!.controls).toEqual(runtime.controls);
    });

    it('does not set plan mode again when the plan is approved while the context resolves', async () => {
      // Arrange
      const { runtime, runner, journal } = await started({ tasks: [aTask({ planFirst: true })] });
      runtime.lastSession.modes.length = 0;
      const resolve = TaskContextResolver.prototype.resolve;
      vi.spyOn(TaskContextResolver.prototype, 'resolve').mockImplementation(async function (
        this: TaskContextResolver,
        task,
      ) {
        journal.save({ ...journal.get('task-1')!, planFirst: false });
        journal.record('task-1', { type: 'controls', controls: { currentModeId: 'default' } });
        return resolve.call(this, task);
      });

      // Act
      await runner.setRunMode('task-1', 'plan');

      // Assert
      expect(runtime.lastSession.modes).toEqual([]);
    });

    it('skips the mode change when the task context is gone', async () => {
      const { runtime, runner, staff } = await started();
      await staff.remove('staff-1');

      await runner.setRunMode('task-1', 'plan');

      expect(runtime.lastSession.modes).toEqual([]);
    });

    it('keeps a task stopped when its harness fails after the stop', async () => {
      const context = setup();
      context.runtime.nextFailure = new HarnessUnavailableFailure('harness-1', 'gone');
      await context.journal.load();

      const starting = context.runner.start('task-1', { kind: 'first' });
      await context.runner.stop('task-1');
      await starting;

      expect(context.journal.get('task-1')).toEqual(expect.objectContaining({ status: 'stopped' }));
      expect(context.journal.get('task-1')!.failure).toBeUndefined();
    });

    it('withdraws a raised hand when the turn fails', async () => {
      const { runtime } = await started();
      const decision = runtime.lastSession.requestPermission({
        id: 'p1',
        title: 'Run',
        toolKind: 'execute',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
      await flush();

      runtime.lastSession.failTurn('Connection lost');

      expect(await decision).toEqual({ outcome: 'cancelled' });
    });

    it('refuses to start a task that is already running', async () => {
      const { runner } = await started();

      const [, failure] = await runner.start('task-1', { kind: 'first' });

      expect(failure).toEqual(new InvalidTaskTransitionFailure('task-1', 'working', 'start'));
    });

    it('refuses to close or stop a task in the wrong state', async () => {
      const { runner, journal } = await started();

      const [, closeFailure] = await runner.close('task-1');
      journal.save({ ...journal.get('task-1')!, status: 'closed' });
      const [, stopFailure] = await runner.stop('task-1');

      expect(closeFailure).toEqual(new InvalidTaskTransitionFailure('task-1', 'working', 'close'));
      expect(stopFailure).toEqual(new InvalidTaskTransitionFailure('task-1', 'closed', 'stop'));
    });
  });

  describe('a card asked while the task is set up', () => {
    const ask = (id = 'ask-1') => ({
      id,
      title: 'Run the tests',
      toolKind: 'execute' as const,
      options: [
        { id: 'allow', name: 'Allow', kind: 'allow_once' as const },
        { id: 'reject', name: 'Reject', kind: 'reject_once' as const },
      ],
    });

    /** A task whose start holds on setting the mode, with a card its agent asked meanwhile. */
    async function askedWhileModeSet(options: Parameters<typeof setup>[0] = {}) {
      const context = setup(options);
      context.runtime.controls = { ...context.runtime.controls, currentModeId: 'plan' };
      context.runtime.holdMode = true;
      await context.journal.load();
      const start = context.runner.start('task-1', { kind: 'first' });
      await flush();
      const session = context.runtime.lastSession;
      const decision = session.requestPermission(ask());
      await flush();
      return { ...context, start, session, decision };
    }

    /** A task whose session is still opening, with a card its agent asked meanwhile. */
    async function askedWhileOpening(options: Parameters<typeof setup>[0] = {}) {
      const context = setup(options);
      context.runtime.holdOpen = true;
      await context.journal.load();
      const start = context.runner.start('task-1', { kind: 'first' });
      await flush();
      const decision = context.runtime.requests[0]!.listener.onPermission(ask());
      await flush();
      return { ...context, start, decision };
    }

    const shown = (journal: TaskJournal) => {
      const task = journal.get('task-1')!;
      return { status: task.status, card: task.pendingPermission?.title, turns: task.turns };
    };

    /** Lets `count` microtasks run, to land between two steps of a start. */
    async function microticks(count: number) {
      for (let tick = 0; tick < count; tick += 1) await Promise.resolve();
    }

    /** A start whose set-up ends `offset` microtasks before its agent asks; after it asks, when negative. */
    async function askedAsSetUpEnds(offset: number) {
      const context = setup();
      context.runtime.controls = { ...context.runtime.controls, currentModeId: 'plan' };
      context.runtime.holdMode = true;
      await context.journal.load();
      const start = context.runner.start('task-1', { kind: 'first' });
      await flush();
      const session = context.runtime.lastSession;
      if (offset >= 0) {
        session.finishMode();
        await microticks(offset);
      }
      const decision = session.requestPermission(ask());
      if (offset < 0) {
        await microticks(-offset);
        session.finishMode();
      }
      await flush();
      return { ...context, start, session, decision };
    }

    const AROUND_THE_END = Array.from({ length: 31 }, (_, index) => index - 15);

    describe('happy path', () => {
      it.each(['allow', 'reject'])(
        'keeps a card asked while the mode is set, and sends the prompt once after %s',
        async (optionId) => {
          // Arrange
          const { session, journal, permissions, decision } = await askedWhileModeSet();
          session.finishMode();
          await flush();
          const unanswered = { ...shown(journal), prompts: session.prompts.length };

          // Act
          permissions.answer('task-1', cardOf(journal), optionId);
          await flush();

          // Assert
          expect({
            unanswered,
            decision: await decision,
            answered: shown(journal),
            prompts: session.prompts.length,
          }).toEqual({
            unanswered: { status: 'waiting', card: 'Run the tests', turns: 0, prompts: 0 },
            decision: { outcome: 'selected', optionId },
            answered: { status: 'working', card: undefined, turns: 1 },
            prompts: 1,
          });
        },
      );

      it.each(['allow', 'reject'])(
        'keeps a card still open when the session opens, and sends the prompt once after %s',
        async (optionId) => {
          // Arrange
          const { runtime, journal, permissions } = await askedWhileOpening();
          runtime.finishOpen();
          await flush();
          const unanswered = {
            ...shown(journal),
            session: journal.get('task-1')?.sessionId,
            prompts: runtime.lastSession.prompts.length,
          };

          // Act
          permissions.answer('task-1', cardOf(journal), optionId);
          await flush();

          // Assert
          expect({
            unanswered,
            answered: shown(journal),
            prompts: runtime.lastSession.prompts.length,
          }).toEqual({
            unanswered: {
              status: 'waiting',
              card: 'Run the tests',
              turns: 0,
              session: 'session-1',
              prompts: 0,
            },
            answered: { status: 'working', card: undefined, turns: 1 },
            prompts: 1,
          });
        },
      );

      it('waits for every card in line before the prompt', async () => {
        // Arrange
        const { session, journal, permissions } = await askedWhileModeSet();
        void session.requestPermission(ask('ask-2'));
        await flush();
        session.finishMode();
        await flush();

        // Act
        permissions.answer('task-1', cardOf(journal), 'allow');
        await flush();
        const between = session.prompts.length;
        permissions.answer('task-1', cardOf(journal), 'allow');
        await flush();

        // Assert
        expect({ between, after: session.prompts.length }).toEqual({ between: 0, after: 1 });
      });

      it('goes on as before when the card is answered before set-up ends', async () => {
        // Arrange
        const { session, journal, permissions } = await askedWhileModeSet();
        permissions.answer('task-1', cardOf(journal), 'allow');
        await flush();
        const answered = { ...shown(journal), prompts: session.prompts.length };

        // Act
        session.finishMode();
        await flush();

        // Assert
        expect({ answered, after: shown(journal), prompts: session.prompts.length }).toEqual({
          answered: { status: 'starting', card: undefined, turns: 0, prompts: 0 },
          after: { status: 'working', card: undefined, turns: 1 },
          prompts: 1,
        });
      });

      it('withdraws the old session’s card when its person is edited, and lets the new one ask', async () => {
        // Arrange
        const { runtime, runner, staff, journal, permissions, decision } =
          await askedWhileOpening();
        const old = runtime.requests[0]!.listener;
        runtime.holdClose = true;
        await staff.save({ ...aStaffMember(), modelId: 'sonnet' });
        await runner.recycle('staff-1');

        // Act
        runtime.finishOpen();
        await flush();
        const closing = { ...shown(journal), decision: await decision };
        const late = old.onPermission(ask('late'));
        await flush();
        runtime.holdClose = false;
        runtime.lastSession.finishClose();
        await flush();
        const gone = { ...shown(journal), decision: await late };
        const again = runtime.requests[1]!.listener.onPermission(ask('again'));
        await flush();
        const asked = shown(journal);
        runtime.finishOpen();
        await flush();
        permissions.answer('task-1', cardOf(journal), 'allow');
        await flush();

        // Assert
        expect({
          closing,
          gone,
          asked,
          again: await again,
          status: journal.get('task-1')?.status,
          prompts: runtime.sessions.map((session) => session.prompts.length),
        }).toEqual({
          closing: {
            status: 'starting',
            card: undefined,
            turns: 0,
            decision: { outcome: 'cancelled' },
          },
          gone: {
            status: 'starting',
            card: undefined,
            turns: 0,
            decision: { outcome: 'cancelled' },
          },
          asked: { status: 'waiting', card: 'Run the tests', turns: 0 },
          again: { outcome: 'selected', optionId: 'allow' },
          status: 'working',
          prompts: [0, 1],
        });
      });

      it.each(
        AROUND_THE_END.flatMap((offset) => [
          { offset, optionId: 'allow' },
          { offset, optionId: 'reject' },
        ]),
      )(
        'sends the prompt once after $optionId of a card asked $offset microtasks from the end of set-up',
        async ({ offset, optionId }) => {
          // Arrange
          const { session, journal, permissions, decision } = await askedAsSetUpEnds(offset);

          // Act
          permissions.answer('task-1', cardOf(journal), optionId);
          await flush();

          // Assert
          expect({
            decision: await decision,
            answered: shown(journal),
            prompts: session.prompts.length,
          }).toEqual({
            decision: { outcome: 'selected', optionId },
            answered: { status: 'working', card: undefined, turns: 1 },
            prompts: 1,
          });
        },
      );

      it.each(AROUND_THE_END)(
        'sends the prompt once when a second card is asked %i microtasks from the first one’s answer',
        async (offset) => {
          // Arrange
          const { session, journal, permissions } = await askedWhileModeSet();
          session.finishMode();
          await flush();
          const first = cardOf(journal);
          if (offset >= 0) {
            permissions.answer('task-1', first, 'allow');
            await microticks(offset);
          }
          void session.requestPermission(ask('ask-2'));
          if (offset < 0) {
            await microticks(-offset);
            permissions.answer('task-1', first, 'allow');
          }
          await flush();

          // Act
          permissions.answer('task-1', cardOf(journal), 'allow');
          await flush();

          // Assert
          expect({ task: shown(journal), prompts: session.prompts.length }).toEqual({
            task: { status: 'working', card: undefined, turns: 1 },
            prompts: 1,
          });
        },
      );

      it('shows the card a restarted task’s agent asks during set-up after a stop', async () => {
        // Arrange
        const { runtime, runner, session, journal, permissions, start } = await askedWhileModeSet();
        await runner.stop('task-1');
        session.finishMode();
        await start;
        void runner.start('task-1', { kind: 'first' });
        await flush();

        // Act
        const decision = runtime.lastSession.requestPermission(ask('again'));
        await flush();
        const asked = shown(journal);
        runtime.lastSession.finishMode();
        permissions.answer('task-1', cardOf(journal), 'allow');
        await flush();

        // Assert
        expect({
          asked,
          decision: await decision,
          prompts: runtime.lastSession.prompts.length,
        }).toEqual({
          asked: { status: 'waiting', card: 'Run the tests', turns: 0 },
          decision: { outcome: 'selected', optionId: 'allow' },
          prompts: 1,
        });
      });
    });

    describe('error handling', () => {
      it.each([
        { way: 'Stop', status: 'stopped' },
        { way: 'a dismissal', status: 'closed' },
        { way: 'a shutdown', status: 'stopped' },
      ])(
        'closes the session with no prompt after $way, on a card that came up as the wait ended',
        async ({ way, status }) => {
          // Arrange
          const context = setup({ tasks: [aTask({ status: 'stopped' })] });
          const { runtime, runner, journal, permissions } = context;
          // The first wait ends although a card is up, as when one comes just after the last answer.
          const cleared = vi.spyOn(permissions, 'cleared').mockResolvedValueOnce(undefined);
          runtime.controls = { ...runtime.controls, currentModeId: 'plan' };
          runtime.holdMode = true;
          await journal.load();
          const start = runner.start('task-1', { kind: 'message', text: 'Also the docs' });
          await flush();
          const session = runtime.lastSession;
          const decision = session.requestPermission(ask());
          await flush();
          session.finishMode();
          await flush();

          // Act
          if (way === 'Stop') await runner.stop('task-1');
          else if (way === 'a dismissal') await runner.dismiss('task-1');
          else await runner.shutdown();
          await start;

          // Assert
          expect({
            waits: cleared.mock.calls.length,
            task: shown(journal),
            decision: await decision,
            closed: session.closed,
            prompts: session.prompts,
            session: runner.hasSession('task-1'),
          }).toEqual({
            waits: 2,
            task: { status, card: undefined, turns: 0 },
            decision: { outcome: 'cancelled' },
            closed: true,
            prompts: [],
            session: false,
          });
        },
      );

      it('keeps the message of a start stopped on a card that came up as the wait ended', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ status: 'stopped' })] });
        const { runtime, runner, journal, permissions } = context;
        vi.spyOn(permissions, 'cleared').mockResolvedValueOnce(undefined);
        runtime.controls = { ...runtime.controls, currentModeId: 'plan' };
        runtime.holdMode = true;
        await journal.load();
        const start = runner.start('task-1', { kind: 'message', text: 'Also the docs' });
        await flush();
        void runtime.lastSession.requestPermission(ask());
        await flush();
        runtime.lastSession.finishMode();
        await flush();
        await runner.stop('task-1');
        await start;

        // Act
        runtime.holdMode = false;
        void runner.start('task-1', { kind: 'first' });
        await flush();

        // Assert
        expect(runtime.lastSession.prompts[0]).toContain('Also the docs');
      });

      it('refuses what a restarted task’s agent asks once it is stopped during set-up, whatever its dial', async () => {
        // Arrange
        const context = setup({ tasks: [aTask({ status: 'stopped', runMode: 'yolo' })] });
        const { runtime, runner, journal } = context;
        runtime.controls = { ...runtime.controls, currentModeId: 'plan' };
        runtime.holdMode = true;
        await journal.load();
        const start = runner.start('task-1', { kind: 'first' });
        await flush();
        await runner.stop('task-1');

        // Act
        const decision = await runtime.lastSession.requestPermission(ask());
        runtime.lastSession.finishMode();
        await start;

        // Assert
        expect(decision).toEqual({ outcome: 'cancelled' });
      });

      it('cancels what the stopped session asks while a new start waits for it to close', async () => {
        // Arrange
        const { runner, session, journal, start } = await askedWhileModeSet();
        session.holdClose = true;
        await runner.stop('task-1');
        session.finishMode();
        await flush();
        void runner.start('task-1', { kind: 'first' });
        await flush();

        // Act
        const late = await session.requestPermission(ask('late'));
        const stopped = shown(journal);
        session.finishClose();
        await start;

        // Assert
        expect({ late, stopped }).toEqual({
          late: { outcome: 'cancelled' },
          stopped: { status: 'stopped', card: undefined, turns: 0 },
        });
      });

      it.each([
        { way: 'Stop', status: 'stopped' },
        { way: 'a dismissal', status: 'closed' },
        { way: 'a shutdown', status: 'stopped' },
      ])('leaves no card and no prompt after $way', async ({ way, status }) => {
        // Arrange
        const { runner, session, journal, decision, start } = await askedWhileModeSet();
        session.finishMode();
        await flush();

        // Act
        if (way === 'Stop') await runner.stop('task-1');
        else if (way === 'a dismissal') await runner.dismiss('task-1');
        else await runner.shutdown();
        await start;

        // Assert
        expect({
          after: shown(journal),
          decision: await decision,
          closed: session.closed,
          prompts: session.prompts,
          session: runner.hasSession('task-1'),
        }).toEqual({
          after: { status, card: undefined, turns: 0 },
          decision: { outcome: 'cancelled' },
          closed: true,
          prompts: [],
          session: false,
        });
      });

      it('refuses to close or interrupt the task, which keeps its card to be answered', async () => {
        // Arrange
        const { runner, session, journal } = await askedWhileModeSet();
        session.finishMode();
        await flush();

        // Act
        const [, notClosed] = await runner.close('task-1');
        const [, notInterrupted] = await runner.interrupt('task-1');

        // Assert
        expect([notClosed, notInterrupted, shown(journal)]).toEqual([
          expect.any(InvalidTaskTransitionFailure),
          expect.any(InvalidTaskTransitionFailure),
          { status: 'waiting', card: 'Run the tests', turns: 0 },
        ]);
      });

      it('keeps what was queued when the session cannot open under a card', async () => {
        // Arrange
        const { runtime, runner, journal, decision, start } = await askedWhileOpening();
        journal.save({ ...journal.get('task-1')!, queuedMessages: ['Also the docs'] });
        runtime.nextFailure = new HarnessUnavailableFailure('claude-code', 'No sessions today');
        runtime.finishOpen();
        await start;
        const failed = { ...shown(journal), decision: await decision };

        // Act
        runtime.holdOpen = false;
        void runner.start('task-1', { kind: 'first' });
        await flush();

        // Assert
        expect(failed).toEqual({
          status: 'failed',
          card: undefined,
          turns: 0,
          decision: { outcome: 'cancelled' },
        });
        expect(runtime.lastSession.prompts[0]).toContain('Also the docs');
      });

      it('withdraws the card before closing a session whose person’s model is not on offer', async () => {
        // Arrange
        const { runtime, journal, decision } = await askedWhileOpening({
          staff: [aStaffMember({ modelId: 'gone' })],
        });
        runtime.holdClose = true;

        // Act
        runtime.finishOpen();
        await flush();

        // Assert
        expect({
          card: journal.get('task-1')?.pendingPermission,
          decision: await decision,
          closed: runtime.lastSession.closed,
        }).toEqual({ card: undefined, decision: { outcome: 'cancelled' }, closed: true });
        runtime.lastSession.finishClose();
      });
    });
  });
});
