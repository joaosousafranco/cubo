import { isDeepStrictEqual } from 'node:util';

import type { AgentActivity, SessionControls } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type Attachment, Attachments } from '@cubo/contract/kernel/Attachments';
import type { CompactionRecord } from '@cubo/contract/kernel/Compaction';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACCESS_OPTIONS, FolderAccess, LEFT_OUT_NOTICE } from '@cubo/contract/kernel/FolderAccess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Tokens, type TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { EffortUnavailableFailure } from '../../models/EffortUnavailableFailure';
import { FolderAccessDeclinedFailure, FolderAccessFailure } from '../../models/FolderAccessFailure';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRules } from '../../models/HarnessRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Instructions } from '../../models/Instructions';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ModelChoice } from '../../models/ModelChoice';
import { ModelUnavailableFailure } from '../../models/ModelUnavailableFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionPolicy } from '../../models/PermissionPolicy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleMatching } from '../../models/RuleMatching';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Staffing } from '../../models/Staffing';
import {
  DESK_TITLE,
  type PermissionOption,
  type Task,
  type TaskFailureInfo,
} from '../../models/Task';
import { CopyTooLargeFailure } from '../../models/TaskCopy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { STALLED_TURN, Teamwork } from '../../models/Teamwork';
import type { UsageRun } from '../../models/UsageEntry';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorktreeNames } from '../../models/WorktreeNames';
import type {
  AgentSession,
  ConnectionFailure,
  PromptContent,
  TurnEnd,
  TurnFailure,
} from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime, REACH_UNHEEDED } from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AttachmentStore } from '../../ports/AttachmentStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Checkpoints } from '../../ports/Checkpoints';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, TextDigest } from '../../ports/System';
import type { CopyOptions } from '../../ports/TaskCopies';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCopies } from '../../ports/TaskCopies';
import type { TestBrowser } from '../../ports/TestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolAccess } from '../../ports/ToolAccess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Worktrees } from '../../ports/Worktrees';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessFolderSync } from '../harness-folder-sync/HarnessFolderSync';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../kept-scripts-service/KeptScriptsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../permission-desk/PermissionDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SidePaneTestBrowsers } from '../side-pane-test-browsers/SidePaneTestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
import type { TaskContext, TaskContextFailure } from '../task-context-resolver/TaskContextResolver';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskContextResolver } from '../task-context-resolver/TaskContextResolver';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import type { StartIntent } from '../task-prompts/TaskPrompts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskPrompts } from '../task-prompts/TaskPrompts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminals } from '../task-terminals/TaskTerminals';
import { TaskTurns } from '../task-turns/TaskTurns';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../tools-service/ToolsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TurnWatch } from '../turn-watch/TurnWatch';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';

/** How a steered message reaches the agent, which never sees the turn it cut short end. */
export const STEER_PREFIX = '[Added while you worked]';
/**
 * Goes ahead of a message kept from a turn that was interrupted or stopped before it, or that asked for a sign-in: the
 * agent may not have had it, and what follows it is not read as a second live order.
 */
export const KEPT_NOTE =
  '[The following was sent earlier and may not have reached you. Where a later message differs, follow the later one.]\n\n';
const KEPT_NOTE_BLOCK: PromptContent = { type: 'text', text: KEPT_NOTE };
const BREAK: PromptContent = { type: 'text', text: '\n\n' };

/** A prompt as it goes to the agent, with what of it is kept should it never get there. */
type Draft = {
  readonly content: readonly PromptContent[];
  /** The user's own words and attachments alone, for a next person who has an opening of their own. */
  readonly bare: readonly PromptContent[];
  readonly attachments: readonly Attachment[];
  /** Whether the content holds the recap of a rewound conversation. */
  readonly recap: boolean;
  /** Whether it holds anything the person wrote or attached, their task description included. */
  readonly own: boolean;
};

/** What a draft is put together from. */
type Parts = {
  /** What goes ahead of the words: the office's blocks and a recap, never renumbered. */
  readonly preamble: string;
  /** What this turn says: the message, whose labels are those of its attachments. */
  readonly words: string;
  /** The user's own words in it. */
  readonly said: string;
  readonly attachments: readonly Attachment[];
  readonly recap: boolean;
  /** Whether the words hold the person's own task description, which `said` does not. */
  readonly described: boolean;
};

/**
 * What a session's first turn is told apart by: the user's own words in it, the recap it carries, if any, and whether it
 * holds the person's task description.
 */
type Opening = { readonly said: string; readonly recap: string; readonly described: boolean };

/** What a session takes from its person, type and skills: a change to any of it needs another session. */
type PersonVersion = {
  readonly instructions: string;
  readonly agentTypeId: string;
  readonly modelId: string | undefined;
  readonly effort: string | undefined;
};

/** A message that starts a task's turn, with the files sent with it, taken as the start begins. */
type Sent = {
  readonly text: string;
  /** The text as a later prompt says it, should this start give up. */
  readonly words: string;
  readonly files: Promise<readonly Attachment[]>;
};

/** A message whose start gave up before any session opened. */
type Held = {
  readonly text: string;
  readonly words: string;
  readonly attachments: readonly Attachment[];
};

/** A model or effort chosen for a person that their harness does not offer now. */
type ChoiceFailure = ModelUnavailableFailure | EffortUnavailableFailure;

/** Why a task gets no folder to work in: the folder could not be made, or the person chose to stop it. */
type FolderFailure = WorkspaceFailure | FolderAccessDeclinedFailure;

/**
 * Runs tasks: opens each task's session in the folder it works in, sends its turns, and starts queued tasks while fewer
 * people work than the office's limit.
 */
@Injectable()
export class TaskRunner {
  private readonly sessions = new Map<string, AgentSession>();
  /** Sessions that already had a turn: their later turns could read the prompt cache. */
  private readonly warm = new WeakSet<AgentSession>();
  private readonly harnessOf = new WeakMap<AgentSession, string>();
  private readonly stopRequests = new Set<string>();
  /** The tasks whose harness is being set back to the mode that asks, so a second report adds no second reset. */
  private readonly modeResets = new Set<string>();
  /** The mode the harness last reported while its task's reset ran: a reset it undid is run again. */
  private readonly modeReports = new Map<string, string>();
  /** The tasks already told that their harness has no mode that asks, which is said once. */
  private readonly unaskedTasks = new Set<string>();
  /** Tasks whose session closes when the turn running now ends, because their person changed. */
  private readonly recycling = new Set<string>();
  /** What each live session was opened with: its person's version, and the digest of the instructions as sent. */
  private readonly opened = new Map<
    string,
    { readonly version: PersonVersion; readonly digest: string }
  >();
  /** Counts the changes to people, types and skills, so a session that opened across one is checked against it. */
  private edits = 0;
  /** Refreshes of the sessions' instructions run one after another, so a session is not closed twice. */
  private refreshing: Promise<void> = Promise.resolve();
  private readonly staffing = new Set<string>();
  private readonly unstaffed = new Set<string>();
  /** Tasks whose agent wrote or called a tool in the turn prompted now, so it has read that prompt. */
  private readonly answered = new Set<string>();
  /**
   * Tasks with a turn under way, ending included, and how many: a task restarted while a turn's checkpoint is taken has
   * two for a moment. Their queued messages are theirs to send, not the dispatcher's.
   */
  private readonly turning = new Map<string, number>();
  /**
   * Starts under way, up to their turn or to giving up, and rewrites of a conversation: another start of the task waits for
   * these.
   */
  private readonly starting = new Map<string, Promise<void>>();
  /** Tasks whose conversation is being rewritten, or is about to be: the turn ending then starts no next one. */
  private readonly rewrites = new Map<string, Promise<void>>();
  /** Messages waiting for a session to open, to go ahead of its first prompt. Lost on an office restart, as `unsent`. */
  private readonly held = new Map<string, readonly Held[]>();
  /** Turns the user interrupted, with what they added when they steered. */
  private readonly interrupts = new Map<string, { readonly steer?: string }>();
  /**
   * What a turn cancelled before its prompt went out would have sent: it goes ahead of the task's next prompt. Held in
   * memory, so an office restart loses it.
   */
  private readonly unsent = new Map<string, Draft>();
  /** The folder each live session works in: where files sent to its agent go. */
  private readonly workspaces = new Map<string, string>();
  /** Checkpoints being taken, with their task: the office waits for them before it stops or drops a task's checkpoints. */
  private readonly taking = new Map<Promise<unknown>, string>();
  /** Sessions being opened: the office waits for them before it stops, so none opens or writes once it has. */
  private readonly opening = new Set<Promise<unknown>>();
  /** Set on shutdown: no task starts after it. */
  private closed = false;
  /** Questions asked about folder access, to give each its own id. */
  private accessAsks = 0;

  constructor(
    private readonly journal: TaskJournal,
    private readonly contexts: TaskContextResolver,
    private readonly runtime: AgentRuntime,
    private readonly permissions: PermissionDesk,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    /** Finds a person for a task that waited in the queue, and hears when a turn ended. */
    @Inject(forwardRef(() => TaskTurns)) private readonly turns: TaskTurns,
    private readonly tools: ToolAccess,
    private readonly worktrees: Worktrees,
    private readonly attachments: AttachmentStore,
    private readonly testBrowsers: SidePaneTestBrowsers,
    /** The rules a task follows now, read before each prompt so a changed rule applies from the next one. */
    private readonly rules: RulesService,
    private readonly usage: UsageLedger,
    /** What the floor has learned, as the block a task's first prompt starts with. */
    private readonly notebook: NotebookService,
    private readonly checkpoints: Checkpoints,
    /** The terminals agents open through the protocol, on their floor. */
    private readonly terminals: TaskTerminals,
    /** Copies of floors without git, one per task. */
    private readonly copies: TaskCopies,
    /** Writes the floor's library into its harness folder as a task starts. */
    private readonly harnessFolders: HarnessFolderSync,
    private readonly prompts: TaskPrompts,
    private readonly staffingCheck: Staffing,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly agentTypeRules: AgentTypeRules,
    private readonly modelChoice: ModelChoice,
    private readonly instructions: Instructions,
    private readonly worktreeNames: WorktreeNames,
    private readonly teamwork: Teamwork,
    private readonly ruleMatching: RuleMatching,
    private readonly harnessRules: HarnessRules,
    private readonly permissionPolicy: PermissionPolicy,
    private readonly officeTools: OfficeTools,
    private readonly folderAccess: FolderAccess,
    private readonly tokenCounts: Tokens,
    private readonly attachmentRules: Attachments,
    /** Watches running turns for an agent that went silent mid-way. */
    private readonly turnWatch: TurnWatch,
    private readonly scripts: KeptScriptsService,
    /** The tools this computer has, listed after the kept scripts in a task's first prompt. */
    private readonly toolsForScripts: ToolsService,
    /** The floor's spec, whose index a task's first prompt carries. */
    private readonly spec: SpecService,
    /** Tells whether the instructions a resumed session was last given are the ones it would get now. */
    private readonly digests: TextDigest,
  ) {}

  hasSession(taskId: string): boolean {
    return this.sessions.has(taskId);
  }

  /**
   * Whether a turn, a start or a rewrite of the task is still under way, though its status may not say so: a turn taking its
   * checkpoint leaves it idle, and a start stopped mid-way leaves it stopped. A message sent meanwhile waits in the queue.
   */
  isBusy(taskId: string): boolean {
    return this.turning.has(taskId) || this.starting.has(taskId);
  }

  /**
   * Starts queued tasks, oldest first, while fewer people work than the office's limit. Each task has a session of its own,
   * so a person's task starts alongside their other work, and one of theirs starts even at the limit while they already work.
   * A task waiting for the first free person of its type is staffed first, and holds a place under the limit meanwhile; one
   * that could not be staffed waits for the next change in the office before it is tried again.
   */
  pump(): void {
    this.unstaffed.clear();
    this.dispatch();
  }

  /** Whether the task's person may take a turn now: they already work, or fewer people work than the office's limit. */
  hasRoomFor(task: Task): boolean {
    const tasks = this.journal.all();
    const alreadyWorking =
      task.staffId !== undefined && this.staffingCheck.isBusy(task.staffId, tasks);
    return (
      alreadyWorking ||
      this.staffingCheck.peopleWorking(tasks) + this.staffing.size <
        this.settings.current().maxWorking
    );
  }

  /**
   * The tasks the user made next start first, the latest made next before the others, whatever their floor; then the
   * messages held at the limit; then the rest of the queue, oldest first. Once the office shuts down nothing starts, so a
   * held message stays held rather than being taken for a start that cannot happen.
   */
  private dispatch(): void {
    if (this.closed) return;
    const queued = this.journal
      .all()
      .filter((task) => task.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const next = queued
      .flatMap((task) => (task.prioritisedAt ? [{ task, at: task.prioritisedAt }] : []))
      .sort((a, b) => b.at.localeCompare(a.at))
      .map(({ task }) => task);
    if (!this.startQueued(next) || !this.sendHeldMessages()) return;
    this.startQueued(queued.filter((task) => task.prioritisedAt === undefined));
  }

  /** Starts the tasks in order while there is room. Whether there may be room left. */
  private startQueued(queued: readonly Task[]): boolean {
    const { maxWorking } = this.settings.current();
    for (const task of queued) {
      const tasks = this.journal.all();
      const alreadyWorking =
        task.staffId !== undefined && this.staffingCheck.isBusy(task.staffId, tasks);
      if (
        this.staffingCheck.peopleWorking(tasks) + this.staffing.size >= maxWorking &&
        !alreadyWorking
      ) {
        return false;
      }
      if (task.staffId) {
        void this.start(task.id, { kind: 'first' });
      } else if (!this.staffing.has(task.id) && !this.unstaffed.has(task.id)) {
        this.staffing.add(task.id);
        void this.turns.staffWaiting(task).then((staffed) => {
          this.staffing.delete(task.id);
          if (!staffed) this.unstaffed.add(task.id);
          this.dispatch();
        });
      }
    }
    return true;
  }

  /**
   * Sends the messages held for idle or stopped tasks while the office was at its limit, the longest waiting first, while
   * there is room. Whether there may be room left for queued tasks.
   */
  private sendHeldMessages(): boolean {
    const held = this.journal
      .all()
      .filter(
        (task) =>
          task.queuedMessages.length > 0 &&
          (task.status === 'idle' || this.taskLifecycle.canRestart(task)),
      )
      .filter((task) => !this.isBusy(task.id))
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    for (const task of held) {
      if (!this.hasRoomFor(task)) return false;
      const text = task.queuedMessages.join('\n\n');
      this.journal.save({ ...task, queuedMessages: [] });
      if (task.status === 'idle' && this.sessions.has(task.id)) void this.runTurn(task.id, text);
      else void this.start(task.id, { kind: 'message', text });
    }
    return true;
  }

  async start(
    taskId: string,
    intent: StartIntent,
  ): Promise<Result<void, InvalidTaskTransitionFailure>> {
    // Two starts at once would share the session and a stop, so this one waits for the one under way.
    while (this.starting.has(taskId)) await this.starting.get(taskId);
    const task = this.journal.get(taskId)!;
    if (this.closed) {
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'start'));
    }
    const [starting, failure] = this.taskLifecycle.markStarting(task, this.clock.now());
    if (failure) {
      return Fail(failure);
    }
    // Not before: the starts waited for above may still be closing a session that was stopped.
    this.permissions.startBegins(taskId);
    // Its files are taken now: those of a message sent while the session opens are that message's.
    const sent = intent.kind === 'message' ? this.sentBy(taskId, intent) : undefined;
    const preparing = this.prepare(starting, intent, sent);
    // A rewrite asked meanwhile has taken the place, which is then its to give up.
    const done = () => {
      if (this.starting.get(taskId) === underWay) this.starting.delete(taskId);
    };
    const underWay: Promise<void> = preparing.then(done, done);
    this.starting.set(taskId, underWay);
    const begun = await preparing;
    if (begun) await begun.turn;
    else this.pumpIfQueued(taskId);
    return Ok(undefined);
  }

  private sentBy(taskId: string, intent: StartIntent & { readonly kind: 'message' }): Sent {
    const { text, followsOn } = intent;
    return {
      text,
      words: followsOn === 'steered' ? `${STEER_PREFIX} ${text}` : text,
      files: this.attachments.take(this.taskLifecycle.placeOf(this.journal.get(taskId)!)),
    };
  }

  /**
   * Opens what the turn needs and starts it: none when the task cannot, or should no longer, take one. The turn is given
   * wrapped, so that what waits for the start does not wait for the turn too.
   */
  private async prepare(
    starting: Task,
    intent: StartIntent,
    sent: Sent | undefined,
  ): Promise<{ readonly turn: Promise<void> } | undefined> {
    const taskId = starting.id;
    const previousSessionId = starting.sessionId;
    const pending = this.open(starting, sent);
    this.opening.add(pending);
    const opened = await pending;
    this.opening.delete(pending);
    if (!opened) {
      return undefined;
    }
    const { session, live } = opened;
    const resumedContext = live || session.resumed;
    if (previousSessionId && !resumedContext) {
      this.journal.record(taskId, {
        type: 'notice',
        severity: 'warning',
        text: 'office:session-not-resumed',
      });
    }
    if (!resumedContext && this.journal.get(taskId)!.usage)
      this.journal.change(taskId, (task) => this.taskLifecycle.contextStartedOver(task));
    await this.applyRunMode(taskId, 'start');
    // Its agent may have asked without holding up the set-up: the turn waits for the answers. A card can also come up just
    // as the last one is answered, so this looks again, and nothing is awaited from here to the turn's start.
    while (this.permissions.isAsking(taskId)) await this.permissions.cleared(taskId);
    // Dismissed while its run mode was set: the task is closed and its session gone, so no turn starts.
    if (this.journal.get(taskId)!.status === 'closed') {
      this.stopRequests.delete(taskId);
      return undefined;
    }
    // Stopped while its run mode was set: its session closes and no turn starts.
    if (this.stopRequests.delete(taskId)) {
      await this.keepSent(taskId, session, sent);
      await this.closeSession(taskId, session);
      return undefined;
    }
    const opening = this.prompts.promptFor(starting, intent, resumedContext);
    // After a rewind the new session starts from a recap of the conversation up to there; it is said once.
    // It stays on the task until a prompt goes out; a kept prompt that already holds it does not get it twice.
    const recap = resumedContext || this.unsent.get(taskId)?.recap ? '' : (starting.recap ?? '');
    const steered = intent.kind === 'message' && intent.followsOn === 'steered' && resumedContext;
    const turn = this.runTurn(
      taskId,
      opening,
      steered ? `${STEER_PREFIX} ${opening}` : opening,
      {
        said: sent ? sent.text : '',
        recap,
        described: intent.kind === 'first' && this.describedByPerson(starting),
      },
      sent?.files,
    );
    return { turn };
  }

  async send(taskId: string, text: string): Promise<void> {
    await this.runTurn(taskId, text);
  }

  /**
   * Cancels what the person is doing now; the task stays with them, idle and ready for the next message. With `steer`, that
   * message goes at once: ACP has no way to add to a running turn, so the turn ends and a new one starts with it.
   */
  async interrupt(
    taskId: string,
    steer?: string,
  ): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const task = this.journal.get(taskId)!;
    const session = this.sessions.get(taskId);
    const inTurn = task.status === 'working' || task.status === 'waiting';
    // A card shown before the turn belongs to the start, which only a stop ends.
    if (!inTurn || !session || task.pendingPermission?.beforeSession) {
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'interrupt'));
    }
    // A second interrupt before the turn ended adds to the first one's steer, which has not gone out either.
    const steers = [this.interrupts.get(taskId)?.steer, steer].filter((each) => each !== undefined);
    this.interrupts.set(taskId, steers.length === 0 ? {} : { steer: steers.join('\n\n') });
    this.permissions.cancel(taskId);
    await session.cancel();
    return Ok(undefined);
  }

  /**
   * Carries on the turns that stalled: their agent went silent mid-way, with nothing running, and nothing would end the turn
   * on its own. Each is told so in a new turn; one that stalls again and again is stopped for the user instead.
   */
  async carryOnStalled(): Promise<void> {
    const stalled = this.turnWatch.stalled(this.journal.all(), (taskId) =>
      this.terminals.busy(taskId),
    );
    for (const taskId of stalled) {
      if (this.turnWatch.stallSeen(taskId) === 'carry-on') {
        this.journal.record(taskId, {
          type: 'notice',
          severity: 'warning',
          text: 'office:turn-stalled',
        });
        await this.interrupt(taskId, STALLED_TURN);
      } else {
        this.journal.record(taskId, {
          type: 'notice',
          severity: 'error',
          text: 'office:turn-stalled-stopped',
        });
        await this.stop(taskId);
      }
    }
  }

  async stop(taskId: string): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const task = this.journal.get(taskId)!;
    // Waiting on a card before its turn, the task is still starting: no turn's end would mark it stopped.
    const asking = task.pendingPermission?.beforeSession;
    if (task.status === 'working' || (task.status === 'waiting' && !asking)) {
      this.stopRequests.add(taskId);
      this.permissions.cancel(taskId);
      await this.sessions.get(taskId)?.cancel();
      return Ok(undefined);
    }
    const [stopped, failure] = this.taskLifecycle.taskStopped(task, this.clock.now());
    if (failure) {
      return Fail(failure);
    }
    if (task.status === 'starting' || asking) {
      this.stopRequests.add(taskId);
    }
    this.journal.save(stopped);
    this.permissions.abortChecks(taskId);
    if (asking) this.permissions.cancel(taskId);
    this.pump();
    return Ok(undefined);
  }

  async close(taskId: string): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const [closed, failure] = this.taskLifecycle.closeTask(
      this.journal.get(taskId)!,
      this.clock.now(),
    );
    if (failure) {
      return Fail(failure);
    }
    await this.release(closed);
    return Ok(undefined);
  }

  /**
   * Closes a task whatever it is doing, as firing its person does: a turn running is cancelled and its end ignored, and a
   * session still opening is closed once it opens.
   */
  async dismiss(taskId: string): Promise<void> {
    const task = this.journal.get(taskId)!;
    if (task.status === 'closed') return;
    if (this.taskLifecycle.isActive(task)) {
      this.stopRequests.add(taskId);
      this.permissions.cancel(taskId);
    }
    const closed = this.taskLifecycle.abandonTask(task, this.clock.now());
    // Closed before the cancel, so the turn's end finds it closed.
    this.journal.save(closed);
    await this.sessions.get(taskId)?.cancel();
    await this.release(closed);
  }

  /**
   * Hands an idle task to the next step of its playbook: its person's session closes, and the task waits for the first free
   * person of the step's agent type, who opens a session of their own in the same folder, with the same office tools.
   */
  async handOver(
    taskId: string,
    agentType: { readonly id: string; readonly harnessId?: string },
  ): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const harnessId = this.agentTypeRules.harnessIdOf(
      agentType,
      this.settings.current().officeHarnessId,
    );
    const [queued, failure] = this.taskLifecycle.handTaskOver(
      this.journal.get(taskId)!,
      { id: agentType.id, harnessId },
      this.clock.now(),
    );
    if (failure) return Fail(failure);
    this.journal.save(queued);
    this.keepOnlyUserWords(taskId);
    await this.closeSession(taskId, this.sessions.get(taskId));
    this.pump();
    return Ok(undefined);
  }

  /**
   * Holds the task while its conversation is rewritten: no turn or start of it begins meanwhile, so what is sent waits in
   * the queue and goes once the work is done, or has failed. The place is taken at once, ahead of the starts already
   * waiting; the work runs after a start under way, an earlier rewrite and a checkpoint being taken. A turn may have begun
   * before it could run, so the work checks the task again. `forget` closes the session, so that the next message starts a
   * new one, and lets go of what was not sent, as that belongs to the conversation rewritten.
   */
  async rewriting<T>(
    taskId: string,
    work: (forget: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const before = this.starting.get(taskId);
    const working = (async () => {
      await before;
      await this.checkpointsTaken(taskId);
      return work(() => this.forget(taskId));
    })();
    const done = () => {
      if (this.starting.get(taskId) !== held) return;
      this.starting.delete(taskId);
      this.rewrites.delete(taskId);
    };
    const held: Promise<void> = working.then(done, done);
    this.starting.set(taskId, held);
    this.rewrites.set(taskId, held);
    try {
      return await working;
    } finally {
      this.pumpIfQueued(taskId);
    }
  }

  private async forget(taskId: string): Promise<void> {
    this.unsent.delete(taskId);
    this.held.delete(taskId);
    await this.closeSession(taskId, this.sessions.get(taskId));
  }

  /** Waits for the task's checkpoints being taken now. */
  private checkpointsTaken(taskId: string): Promise<unknown> {
    return Promise.all(
      [...this.taking].filter(([, owner]) => owner === taskId).map(([taking]) => taking),
    );
  }

  /**
   * Saves the closed task and lets go of what it held: its session, its office tools, its attachments, its worktree and its
   * copy (whose changes were accepted by now, or let go).
   */
  private async release(closed: Task): Promise<void> {
    const taskId = closed.id;
    this.journal.save(closed);
    this.unsent.delete(taskId);
    this.held.delete(taskId);
    await this.closeSession(taskId, this.sessions.get(taskId));
    this.tools.revoke(taskId);
    await this.testBrowsers.close(taskId);
    const place = this.taskLifecycle.placeOf(closed);
    await this.attachments.discard(place);
    // A checkpoint still being taken would write its folder back after the drop.
    await this.checkpointsTaken(taskId);
    await this.checkpoints.drop(place);
    // The branch stays; git keeps a worktree with changes nobody committed, and so does the office.
    if (closed.worktree) await this.worktrees.remove(closed.worktree);
    const [, copyFailure] = closed.copy ? await this.copies.remove(closed.copy) : [];
    if (copyFailure) {
      // On Windows a program holding a file in the copy keeps it from being deleted.
      this.journal.addEntry(taskId, {
        kind: 'notice',
        severity: 'warning',
        text: `${copyFailure.message} Close the program holding it and delete ${closed.copy?.path} by hand.`,
      });
    }
    this.pump();
  }

  /**
   * A person's agent type or model changed: each of their live sessions closes, at once when it is between turns or else
   * when the turn running now ends, so their next turn opens a session as they now are (picking the conversation up again
   * where the harness can).
   */
  async recycle(staffId: string): Promise<void> {
    this.edits += 1;
    for (const task of this.journal.all()) {
      const session = this.sessions.get(task.id);
      if (task.staffId === staffId && session) await this.recycleTask(task.id, session);
    }
  }

  /**
   * An agent type or a skill changed: each live session whose instructions would now read differently is recycled, the
   * way a person's change does it. Comparing what they would read, not what was edited, leaves alone a save that changed
   * nothing, a skill's body (read when asked for), and a skill the session's floor or type does not have.
   */
  refreshInstructions(): Promise<void> {
    this.edits += 1;
    this.refreshing = this.refreshing.then(() => this.refreshAll());
    return this.refreshing;
  }

  private async refreshAll(): Promise<void> {
    for (const task of this.journal.all()) {
      const session = this.sessions.get(task.id);
      if (!session) continue;
      const [context, failure] = await this.contexts.resolve(task);
      // A task whose context cannot be read now keeps the session it has, and one that closed meanwhile has none to recycle.
      if (failure || this.sessions.get(task.id) !== session) continue;
      if (this.composeFor(context) !== this.opened.get(task.id)!.version.instructions)
        await this.recycleTask(task.id, session);
    }
  }

  private async recycleTask(taskId: string, session: AgentSession): Promise<void> {
    const status = this.journal.get(taskId)!.status;
    // A turn still ending uses the session: what follows it opens the new one.
    const between = (status === 'idle' || status === 'stopped') && !this.turning.has(taskId);
    if (between) await this.closeSession(taskId, session);
    else this.recycling.add(taskId);
  }

  /** The instructions of the person's type and skills on their floor, without what is fixed for the task (its browser). */
  private composeFor(context: TaskContext): string {
    return this.instructions.composeInstructions({
      ...context,
      teamwork: this.settings.current().teamwork,
    });
  }

  private async recycleIfAsked(taskId: string, session: AgentSession | undefined): Promise<void> {
    if (this.recycling.has(taskId)) await this.closeSession(taskId, session);
  }

  /**
   * Closes the session a change marked while the turn ran or ended, as the last turn lets the task go: still busy then, so
   * what was queued goes to a new one. A task restarted meanwhile keeps it for its new turn.
   */
  private async recycleOnRelease(taskId: string): Promise<void> {
    const last = this.turning.get(taskId) === 1;
    if (last && !this.taskLifecycle.isActive(this.journal.get(taskId)!))
      await this.recycleIfAsked(taskId, this.sessions.get(taskId));
  }

  async setRunMode(taskId: string, runMode: RunMode): Promise<void> {
    this.journal.save(
      this.taskLifecycle.changeRunMode(this.journal.get(taskId)!, runMode, this.clock.now()),
    );
    await this.applyRunMode(taskId);
  }

  async setModel(taskId: string, modelId: string): Promise<void> {
    const session = this.sessions.get(taskId);
    if (!session) {
      return;
    }
    const [, failure] = await session.setModel(modelId);
    if (!failure) {
      this.journal.record(taskId, {
        type: 'controls',
        controls: { currentModelId: modelId, ...this.effortsOf(session) },
      });
    }
  }

  async setEffort(taskId: string, effortId: string): Promise<void> {
    const session = this.sessions.get(taskId);
    if (!session) {
      return;
    }
    const [, failure] = await session.setEffort(effortId);
    if (!failure) {
      this.journal.record(taskId, { type: 'controls', controls: { currentEffortId: effortId } });
    }
  }

  async shutdown(): Promise<void> {
    this.closed = true;
    for (const task of this.journal.all().filter((task) => this.taskLifecycle.isActive(task))) {
      this.stopRequests.add(task.id);
      this.permissions.cancel(task.id);
      this.journal.save(this.taskLifecycle.taskStopped(task, this.clock.now())[0]!);
    }
    // A task still opening its session is stopped now: it closes that session once it opens.
    await Promise.all([...this.opening]);
    await Promise.all(
      [...this.sessions.entries()].map(([taskId, session]) => this.closeSession(taskId, session)),
    );
    await this.testBrowsers.closeAll();
    await Promise.all([...this.taking.keys()]);
  }

  /** The efforts a session offers now, as a new model brings its own levels or none. */
  private effortsOf(session: AgentSession): Partial<SessionControls> {
    const { efforts = [], currentEffortId } = session.controls;
    return { efforts, ...(currentEffortId ? { currentEffortId } : {}) };
  }

  /** The task's own test browser, when its agent type uses one; a task whose browser cannot start runs without. */
  private async testBrowserFor(task: Task, context: TaskContext): Promise<TestBrowser | undefined> {
    if (!this.officeTools.officeToolsOf(context.agentType).includes('browser')) return undefined;
    const [browser, failure] = await this.testBrowsers.open(this.taskLifecycle.placeOf(task));
    if (failure) {
      this.journal.addEntry(task.id, {
        kind: 'notice',
        severity: 'warning',
        text: `This task has no test browser: ${failure.message} It goes on without one.`,
      });
      return undefined;
    }
    return browser;
  }

  /**
   * Opens the task's session, or keeps the one it has unless that one is due to be recycled: none when it cannot open, or
   * when the task was stopped while it opened, whose session then closes. A message the start took is kept either way.
   */
  private async open(
    starting: Task,
    sent: Sent | undefined,
  ): Promise<{ readonly session: AgentSession; readonly live: boolean } | undefined> {
    const taskId = starting.id;
    this.journal.save(starting);
    await this.journal.transcript(taskId);
    await this.recycleIfAsked(taskId, this.sessions.get(taskId));
    const live = this.sessions.get(taskId);
    const [session, connectionFailure] = live ? Ok(live) : await this.connect(starting);
    if (connectionFailure) {
      await this.hold(taskId, sent);
      // The failure clears the queue: what waited behind the message is held too.
      if (!(connectionFailure instanceof FolderAccessDeclinedFailure)) this.holdQueued(taskId);
      // A stop asked while it opened is done with: left there, it would end the next start.
      this.stopRequests.delete(taskId);
    }
    // Stopped while it waited on a question about its folder, or the person chose to stop it there.
    if (connectionFailure instanceof FolderAccessDeclinedFailure) {
      const waiting = this.journal.get(taskId)!;
      const [stopped] = connectionFailure.cancelled
        ? this.taskLifecycle.taskCancelled(waiting, this.clock.now())
        : this.taskLifecycle.taskStopped(waiting, this.clock.now());
      if (stopped) this.journal.save(stopped);
      this.pump();
      return undefined;
    }
    if (connectionFailure) {
      this.fail(taskId, connectionFailure);
      return undefined;
    }
    if (this.stopRequests.delete(taskId)) {
      await this.keepSent(taskId, session, sent);
      await this.closeSession(taskId, session);
      return undefined;
    }
    this.sessions.set(taskId, session);
    this.journal.save(
      this.taskLifecycle.sessionOpened(
        this.journal.get(taskId)!,
        session.id,
        session.controls,
        this.clock.now(),
        this.opened.get(taskId)!.digest,
      )[0]!,
    );
    return { session, live: Boolean(live) };
  }

  private versionOf(context: TaskContext): PersonVersion {
    const { agentTypeId, modelId, effort } = context.member;
    return { instructions: this.composeFor(context), agentTypeId, modelId, effort };
  }

  /**
   * Opens a session with the task's person as they are: one edited while it opened is closed and opened again, as there
   * was no live session to recycle then.
   */
  private async connect(
    task: Task,
  ): Promise<
    Result<AgentSession, ConnectionFailure | TaskContextFailure | FolderFailure | ChoiceFailure>
  > {
    const edits = this.edits;
    const [session, failure] = await this.openFor(task);
    if (failure) return Fail(failure);
    // Placed before the check, as placing files takes a while: an edit made meanwhile is seen too.
    await this.keepHeld(task.id, session);
    if (!(await this.editedSince(task, edits))) return Ok(session);
    await this.discard(task.id, session);
    return this.connect(task);
  }

  /** Closes a session no turn will use. What it asked is withdrawn while it can still be told, and again for stragglers. */
  private async discard(taskId: string, session: AgentSession): Promise<void> {
    this.permissions.withdrawBeforeSession(taskId);
    await session.close();
    this.permissions.withdrawBeforeSession(taskId);
  }

  /** Whether the task's person changed since `edits`; a task asked to stop opens no other session. */
  private async editedSince(task: Task, edits: number): Promise<boolean> {
    let checked = edits;
    while (checked !== this.edits && !this.stopRequests.has(task.id)) {
      checked = this.edits;
      const [context] = await this.contexts.resolve(task);
      if (context && !isDeepStrictEqual(this.versionOf(context), this.opened.get(task.id)!.version))
        return true;
    }
    return false;
  }

  private async openFor(
    task: Task,
  ): Promise<
    Result<AgentSession, ConnectionFailure | TaskContextFailure | FolderFailure | ChoiceFailure>
  > {
    const [context, contextFailure] = await this.contexts.resolve(task);
    if (contextFailure) {
      return Fail(contextFailure);
    }
    const [cwd, workspaceFailure] = await this.workspaceFor(task, context);
    if (workspaceFailure) {
      return Fail(workspaceFailure);
    }
    this.workspaces.set(task.id, cwd);
    this.permissions.worksIn(task.id, cwd);
    const { harness } = context;
    // Best-effort, so the folder shows the floor's skills and agents; a task runs whether or not the write lands.
    await this.harnessFolders.sync(task.floorId, harness).catch(() => undefined);
    const modelId = this.modelChoice.modelFor(context.member.modelId, harness.tierMap);
    const tools = this.tools.grant(task.id);
    const browser = await this.testBrowserFor(task, context);
    const version = this.versionOf(context);
    const composed = version.instructions;
    const instructions = browser ? `${composed}\n\n${browser.guide}` : composed;
    const digest = this.digests.digest(instructions);
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd,
      instructions,
      listener: {
        onActivity: (activity) => {
          this.turnWatch.heard(task.id, activity);
          if (this.answers(activity)) this.answered.add(task.id);
          this.journal.record(task.id, activity);
          if (activity.type === 'compaction') this.compacted(task.id, activity.record);
          // The harness moved its own mode (a plan approved, say): the office puts it back to the mode that asks.
          if (activity.type === 'controls' && activity.controls.currentModeId !== undefined) {
            if (this.modeResets.has(task.id))
              this.modeReports.set(task.id, activity.controls.currentModeId);
            void this.applyRunMode(task.id, 'reset');
          }
        },
        onReach: REACH_UNHEEDED,
        onPermission: (request, reviewInput) =>
          this.permissions.ask(task.id, request, reviewInput ?? 'none'),
      },
      ...(task.sessionId
        ? {
            resumeSessionId: task.sessionId,
            instructionsChanged: task.instructionsDigest !== digest,
          }
        : {}),
      ...(tools ? { tools } : {}),
      ...(browser ? { servers: [browser.server] } : {}),
      // A type whose people may not run commands gets no terminals.
      ...(context.agentType.mayRun !== false
        ? {
            terminals: this.terminals.forTask({
              ...this.taskLifecycle.placeOf(task),
              name: context.member.name,
              cwd,
            }),
          }
        : {}),
    });
    if (failure) {
      this.permissions.withdrawBeforeSession(task.id);
      if (browser) await this.testBrowsers.close(task.id);
      return Fail(failure);
    }
    this.harnessOf.set(session, harness.id);
    if (modelId && modelId !== session.controls.currentModelId) {
      const [, unavailable] = this.modelChoice.checkModel(modelId, session.controls.models);
      if (unavailable) {
        await this.discard(task.id, session);
        return Fail(unavailable);
      }
      await session.setModel(modelId);
    }
    const effort = context.member.effort;
    const efforts = session.controls.efforts ?? [];
    // A harness or model that offers no effort runs on its own; one that offers them runs the person's.
    if (effort && efforts.length > 0 && effort !== session.controls.currentEffortId) {
      const [, unavailable] = this.modelChoice.checkEffort(effort, efforts);
      if (unavailable) {
        await this.discard(task.id, session);
        return Fail(unavailable);
      }
      await session.setEffort(effort);
    }
    this.opened.set(task.id, { version, digest });
    return Ok(session);
  }

  /**
   * Where the task works: its worktree on a git floor, or its copy on a floor without git, made the first time it starts;
   * else the floor's folder, where a session that moved in stays, and so does a task whose copy would be too large or that
   * already began there.
   */
  private async workspaceFor(
    task: Task,
    { floor, member }: TaskContext,
  ): Promise<Result<string, FolderFailure>> {
    // A sub-task works in its task's folder: the task's worktree or copy, or the floor's folder.
    const own = this.taskLifecycle.folderOf(task, this.journal.parentOf(task));
    if (own) return Ok(own);
    if (task.parentTaskId) return Ok(floor.path);
    // A session that moved in from outside goes on where it began; the director's desk routes the work and never builds
    // it, so it needs no worktree or copy of its own.
    if (task.movedIn || task.inPlace || task.desk) return Ok(floor.path);
    if (floor.git)
      return this.worktreeFor(
        task,
        floor.path,
        this.worktreeNames.worktreeName(member.name, task.id),
        floor.git.baseBranch,
      );
    if (!this.worksInCopies() || task.turns > 0) return Ok(floor.path);
    return this.copyFor(task, this.copies, floor.path);
  }

  /** Whether a task on a floor without git works in a copy of its own: in the office it does, the first time it starts. */
  protected worksInCopies(): boolean {
    return true;
  }

  /** The task's own worktree; when the office may not make it beside the floor's folder, the person says what to do. */
  private async worktreeFor(
    task: Task,
    folder: string,
    name: ReturnType<WorktreeNames['worktreeName']>,
    baseBranch: string | undefined,
  ): Promise<Result<string, FolderFailure>> {
    const [worktree, failure] = await this.worktrees.create(folder, name, baseBranch);
    if (failure instanceof FolderAccessFailure) {
      return this.askForAccess(task, failure, folder, {
        retry: () => this.worktreeFor(task, folder, name, baseBranch),
      });
    }
    if (failure) return Fail(failure);
    this.journal.change(task.id, (current) =>
      this.taskLifecycle.withWorktree(current, worktree, this.clock.now()),
    );
    return Ok(worktree.path);
  }

  /** The task's own copy of the floor's folder; when the office may not read some of it, the person says what to do. */
  private async copyFor(
    task: Task,
    copies: TaskCopies,
    folder: string,
    options: CopyOptions = {},
  ): Promise<Result<string, FolderFailure>> {
    const [copy, failure] = await copies.create(this.taskLifecycle.placeOf(task), folder, options);
    if (failure instanceof CopyTooLargeFailure) return this.workInPlace(task, folder, failure);
    if (failure instanceof FolderAccessFailure) {
      return this.askForAccess(task, failure, folder, {
        retry: () => this.copyFor(task, copies, folder),
        leaveOut: () => this.copyFor(task, copies, folder, { leaveOut: true }),
      });
    }
    if (failure) return Fail(failure);
    this.journal.change(task.id, (current) =>
      this.taskLifecycle.withCopy(current, copy, this.clock.now()),
    );
    if (copy.leftOut) {
      this.journal.addEntry(task.id, {
        kind: 'notice',
        severity: 'warning',
        text: [LEFT_OUT_NOTICE, ...copy.leftOut].join('\n'),
      });
    }
    return Ok(copy.path);
  }

  /**
   * The office may not read some paths of the floor's folder, or may not make the task's worktree beside it: the task
   * waits while the person decides, as long as it takes. They can fix the access and try again, leave the paths out of
   * a copy, work in the floor's folder directly (never for an attempt of a race, which cannot share it) or stop the
   * task. The office never changes access itself.
   */
  private async askForAccess(
    task: Task,
    refused: FolderAccessFailure,
    floorFolder: string,
    ways: {
      readonly retry: () => Promise<Result<string, FolderFailure>>;
      readonly leaveOut?: () => Promise<Result<string, FolderFailure>>;
    },
  ): Promise<Result<string, FolderFailure>> {
    const { folder, need } = refused;
    const access = this.folderAccess.folderAccessQuestion(
      folder,
      refused.refusals.map((each) => each.at),
      refused.system,
      need,
    );
    const count = refused.refusals.length;
    const inPlace = async (): Promise<Result<string, FolderFailure>> => {
      this.journal.change(task.id, (current) => ({ ...current, inPlace: true }));
      const notice = need.need ? 'office:worktree-in-place' : 'office:access-in-place';
      this.journal.addEntry(task.id, { kind: 'notice', severity: 'warning', text: notice });
      return Ok(floorFolder);
    };
    const offered: PermissionOption[] = [
      { id: ACCESS_OPTIONS.retry, name: 'Try again', kind: 'allow_once' },
    ];
    const handlers = new Map<string, () => Promise<Result<string, FolderFailure>>>([
      [ACCESS_OPTIONS.retry, ways.retry],
    ]);
    if (ways.leaveOut) {
      offered.push({
        id: ACCESS_OPTIONS.leaveOut,
        name: 'Leave them out of the copy',
        kind: 'allow_once',
      });
      handlers.set(ACCESS_OPTIONS.leaveOut, ways.leaveOut);
    }
    if (!task.race) {
      offered.push({
        id: ACCESS_OPTIONS.inPlace,
        name: 'Work in the folder directly',
        kind: 'allow_once',
      });
      handlers.set(ACCESS_OPTIONS.inPlace, inPlace);
    }
    offered.push({ id: ACCESS_OPTIONS.cancel, name: 'Cancel', kind: 'reject_once' });
    const decision = await this.permissions.ask(
      task.id,
      {
        id: `folder-access-${task.id}-${++this.accessAsks}`,
        title: need.need
          ? `Cubo may not make the task's folder in ${folder}`
          : `Cubo may not read ${count} ${count === 1 ? 'path' : 'paths'} in ${folder}`,
        detail: [...access.paths, ...(access.more > 0 ? [`and ${access.more} more`] : [])].join(
          '\n',
        ),
        options: offered,
        question: true,
        access,
      },
      'none',
    );
    // Cancel, or the question withdrawn as the task stopped: the task stops. Cancel says the person stopped it, so the
    // transcript never reads as if the office had.
    const chosen = decision.outcome === 'selected' ? handlers.get(decision.optionId) : undefined;
    if (chosen) return chosen();
    const cancelled = decision.outcome === 'selected';
    if (cancelled) {
      this.journal.addEntry(task.id, {
        kind: 'notice',
        severity: 'info',
        text: 'office:access-cancelled',
      });
    }
    return Fail(new FolderAccessDeclinedFailure(folder, cancelled));
  }

  /**
   * The floor's folder is too large to copy: the task works in it, as tasks did before copies, and says so. The attempts of
   * a race cannot share it, so one of them fails instead.
   */
  private workInPlace(
    task: Task,
    folder: string,
    tooLarge: CopyTooLargeFailure,
  ): Result<string, WorkspaceFailure> {
    const size = `${tooLarge.files} files, ${Math.round(tooLarge.bytes / 1024 / 1024)} MB`;
    if (task.race) {
      return Fail(
        new WorkspaceFailure(`The floor's folder is too large to copy for a race (over ${size}).`),
      );
    }
    this.journal.change(task.id, (current) => ({ ...current, inPlace: true }));
    this.journal.addEntry(task.id, {
      kind: 'notice',
      severity: 'warning',
      text: `The floor's folder is too large to copy (over ${size}): this task works in it directly, alongside the others.`,
    });
    return Ok(folder);
  }

  /**
   * A turn; the session's first one (`opening`) also starts with the floor's notebook, its kept scripts, the tools the computer
   * has and its spec's index.
   */
  private async runTurn(
    taskId: string,
    text: string,
    prompt = text,
    opening?: Opening,
    files?: Promise<readonly Attachment[]>,
  ): Promise<void> {
    this.turning.set(taskId, (this.turning.get(taskId) ?? 0) + 1);
    let ended = false;
    try {
      ended = await this.takeTurn(taskId, text, prompt, opening, files);
    } finally {
      await this.recycleOnRelease(taskId);
      const others = this.turning.get(taskId)! - 1;
      if (others > 0) this.turning.set(taskId, others);
      else this.turning.delete(taskId);
    }
    if (ended) this.pump();
    else this.pumpIfQueued(taskId);
  }

  /** Sends what was queued while a start or a turn of the task was under way, now that it let the task go. */
  private pumpIfQueued(taskId: string): void {
    // A task whose floor closed meanwhile is gone.
    if (this.journal.get(taskId)?.queuedMessages.length) this.pump();
  }

  /** One turn, and the turns its queued messages or a steer start. Whether it ended here, so the office moves on. */
  private async takeTurn(
    taskId: string,
    text: string,
    prompt: string,
    opening: Opening | undefined,
    files: Promise<readonly Attachment[]> | undefined,
  ): Promise<boolean> {
    const session = this.sessions.get(taskId)!;
    const [started] = this.taskLifecycle.turnStarted(this.journal.get(taskId)!, this.clock.now());
    // Closed or stopped since its start's last check: it takes no turn.
    if (!started) {
      this.stopRequests.delete(taskId);
      return false;
    }
    this.journal.save(started);
    const attachments = await (files ??
      this.attachments.take(this.taskLifecycle.placeOf(this.journal.get(taskId)!)));
    const entryId = this.addUserEntry(taskId, text, attachments);
    const rules = this.rules.forPlace(this.journal.get(taskId)!);
    const notebook = opening ? this.notebook.open(this.journal.get(taskId)!) : '';
    const scripts = opening ? await this.scripts.open(this.journal.get(taskId)!) : '';
    const toolsList = opening ? await this.toolsForScripts.open(this.journal.get(taskId)!) : '';
    const spec = opening ? this.spec.open(this.journal.get(taskId)!) : '';
    const steered = prompt.startsWith(STEER_PREFIX);
    const recap = opening?.recap ?? '';
    const draft = await this.draft(taskId, session, {
      preamble: `${notebook}${scripts}${toolsList}${spec}${this.ruleMatching.rulesBlock(rules)}${this.prompts.repeatNote(this.journal.get(taskId)!, text)}${recap}`,
      words: prompt,
      said: opening?.said ?? (steered ? prompt : text),
      attachments,
      recap: recap !== '',
      described: opening?.described ?? false,
    });
    const [end, failure] = await this.deliver(taskId, session, draft, steered);
    if (!failure && end.tokens) this.counted(taskId, session, end.tokens);
    const stopRequested = this.stopRequests.delete(taskId);
    const interrupted = this.interrupts.get(taskId);
    this.interrupts.delete(taskId);
    // The stop outweighs the steer, which has not gone out: both wait for the next prompt.
    if (end?.unsent && stopRequested) await this.keepSteers(taskId, session, interrupted?.steer);
    const task = this.journal.get(taskId)!;
    // Dismissed while it worked: the task is closed and its session gone, so how the turn ended no longer matters.
    if (task.status === 'closed') return false;
    if (failure) {
      this.fail(taskId, failure);
      await this.closeSession(taskId, session);
    } else if (interrupted && !stopRequested) {
      this.journal.save(this.taskLifecycle.turnEnded(task, this.clock.now())[0]!);
      this.journal.record(taskId, {
        type: 'notice',
        severity: 'info',
        text: 'office:turn-interrupted',
      });
      await this.checkpoint(taskId, entryId);
      if (interrupted.steer !== undefined && this.stillIdleIn(taskId, session)) {
        await this.followOn(taskId, interrupted.steer, true);
        return false;
      }
      const after = this.journal.get(taskId)!;
      // Interrupted with nothing to say next: no packet comes of it, and only the user's next message moves it on.
      if (after.status === 'idle' && interrupted.steer === undefined)
        this.journal.save({ ...after, turnInterrupted: true });
      // A rewrite took the session: what was to go at once waits in the queue, ahead of what came after it.
      else if (after.status === 'idle')
        this.journal.save({
          ...after,
          queuedMessages: [interrupted.steer!, ...after.queuedMessages],
        });
    } else if (end.stopReason === 'cancelled' || stopRequested) {
      // A shutdown already stopped the task, or it failed, while this turn ran: there is nothing left to stop.
      const [stopped] = this.taskLifecycle.taskStopped(task, this.clock.now());
      if (stopped) this.journal.save(stopped);
    } else {
      this.turnWatch.settled(taskId);
      this.journal.save(this.taskLifecycle.turnEnded(task, this.clock.now())[0]!);
      const notice = this.prompts.noticeForStopReason(end.stopReason);
      if (notice) {
        this.journal.record(taskId, { type: 'notice', severity: 'warning', text: notice });
      }
      await this.checkpoint(taskId, entryId);
      if (this.stillIdleIn(taskId, session) && (await this.sendQueuedMessages(taskId))) {
        return false;
      }
      // Stopped, closed or shut down while the checkpoint was kept: whatever ended the task already freed its place, so
      // the turn neither ends for the staffer nor pumps. A task still idle whose session was closed meanwhile (it was
      // rewound) still ends its turn: its report goes out and its place is freed.
      if (this.closed || this.journal.get(taskId)!.status !== 'idle') return false;
      await this.turns.turnEnded(this.journal.get(taskId)!);
    }
    return true;
  }

  /** Whether the task's description is a person's own words, not those of a colleague, another task or the office. */
  private describedByPerson(task: Task): boolean {
    return (
      !task.parentTaskId && !task.startedFrom && !task.startedByApp && task.prompt !== DESK_TITLE
    );
  }

  /** Whether the agent did this itself in a turn, which shows that it read the prompt. */
  private answers(activity: AgentActivity): boolean {
    if (activity.type === 'message') return activity.role !== 'user';
    return activity.type === 'tool' || activity.type === 'plan';
  }

  /**
   * Prompts the session with what was not sent before, then the draft. A turn interrupted, stopped or dismissed while its
   * prompt was put together is not prompted: an agent may drop a prompt cancelled that early, so it is kept whole for the
   * next one, as is a turn that asks for a sign-in before the agent answered it. After any other failure a kept message
   * is dropped, so it goes out once more at most.
   */
  private async deliver(
    taskId: string,
    session: AgentSession,
    draft: Draft,
    steered: boolean,
  ): Promise<Result<TurnEnd, TurnFailure>> {
    const kept = this.unsent.get(taskId);
    const whole = kept ? this.afterKept(kept, draft, steered) : draft;
    let result: Result<TurnEnd, TurnFailure>;
    if (this.interrupts.has(taskId) || this.stopRequests.has(taskId)) {
      result = Ok({ stopReason: 'cancelled', unsent: true });
    } else {
      this.turnWatch.started(taskId);
      this.answered.delete(taskId);
      this.permissions.turnStarted(taskId);
      result = await session.prompt(whole.content);
      this.permissions.turnEnded(taskId);
      this.turnWatch.ended(taskId);
    }
    const [end, failure] = result;
    // A closed task has no next prompt.
    if (this.journal.get(taskId)!.status === 'closed') return result;
    const signIn = isFailure(HarnessAuthenticationFailure)(failure);
    // A sign-in that ran out partway through: the agent has the message, and may have acted on it.
    const read = signIn && this.answered.has(taskId);
    if (end?.unsent || (signIn && !read)) {
      this.unsent.set(taskId, whole);
    } else if (end) {
      this.unsent.delete(taskId);
      this.recapSent(taskId);
    } else {
      this.unsent.delete(taskId);
      if (kept?.own && !read)
        this.journal.record(taskId, {
          type: 'notice',
          severity: 'warning',
          text: 'office:kept-message-dropped',
        });
    }
    if (failure && whole.recap) this.startsOver(taskId);
    return result;
  }

  /** The kept prompt then the new one. A steer says itself that it came later; any other message needs the note. */
  private afterKept(kept: Draft, next: Draft, steered: boolean): Draft {
    const marked =
      steered || kept.content[0] === KEPT_NOTE_BLOCK
        ? kept.content
        : [KEPT_NOTE_BLOCK, ...kept.content];
    return {
      content: this.paragraphs(marked, next.content),
      bare: this.paragraphs(kept.bare, next.bare),
      ...this.together(kept, next),
    };
  }

  private together(first: Draft, second: Draft): Pick<Draft, 'attachments' | 'recap' | 'own'> {
    return {
      attachments: [...first.attachments, ...second.attachments],
      recap: first.recap || second.recap,
      own: first.own || second.own,
    };
  }

  private paragraphs(
    first: readonly PromptContent[],
    second: readonly PromptContent[],
  ): readonly PromptContent[] {
    return first.length > 0 && second.length > 0
      ? [...first, BREAK, ...second]
      : [...first, ...second];
  }

  /**
   * Keeps the steer of a turn stopped before its prompt, and any that comes while its files are placed: an interrupt asked
   * meanwhile is this turn's, and is not left for the next one.
   */
  private async keepSteers(taskId: string, session: AgentSession, first?: string): Promise<void> {
    let steer = first;
    // A dismissed task has no next prompt, and no folder to place files in.
    while (steer !== undefined && this.journal.get(taskId)!.status !== 'closed') {
      await this.keepSteer(taskId, session, steer);
      steer = this.interrupts.get(taskId)?.steer;
      this.interrupts.delete(taskId);
    }
    // So is a stop asked again meanwhile.
    this.stopRequests.delete(taskId);
  }

  /**
   * A message whose start gave up, with a session open: it waits for the next prompt, as it left the queue already and
   * nothing else holds it.
   */
  private async keepSent(
    taskId: string,
    session: AgentSession,
    sent: Sent | undefined,
  ): Promise<void> {
    if (sent) await this.keepWords(taskId, session, sent.text, sent.words, await sent.files);
  }

  /** The same with no session to put it together for: it is held until one opens. */
  private async hold(taskId: string, sent: Sent | undefined): Promise<void> {
    if (sent)
      this.holdWords(taskId, {
        text: sent.text,
        words: sent.words,
        attachments: await sent.files,
      });
  }

  /** Holds what is queued on a task about to fail; one that was stopped keeps its queue, which starts it again. */
  private holdQueued(taskId: string): void {
    const { status, queuedMessages } = this.journal.get(taskId)!;
    if (status !== 'starting' || queuedMessages.length === 0) return;
    const text = queuedMessages.join('\n\n');
    this.holdWords(taskId, { text, words: text, attachments: [] });
  }

  private holdWords(taskId: string, held: Held): void {
    this.held.set(taskId, [...(this.held.get(taskId) ?? []), held]);
  }

  private async keepHeld(taskId: string, session: AgentSession): Promise<void> {
    const held = this.held.get(taskId) ?? [];
    this.held.delete(taskId);
    for (const { text, words, attachments } of held)
      await this.keepWords(taskId, session, text, words, attachments);
  }

  /** Adds a steer that did not go out to what was kept, with the files sent with it. */
  private async keepSteer(taskId: string, session: AgentSession, steer: string): Promise<void> {
    const attachments = await this.attachments.take(
      this.taskLifecycle.placeOf(this.journal.get(taskId)!),
    );
    await this.keepWords(taskId, session, steer, `${STEER_PREFIX} ${steer}`, attachments);
  }

  /** Keeps a message for the next prompt, after what is kept already, and shows it in the transcript. */
  private async keepWords(
    taskId: string,
    session: AgentSession,
    text: string,
    words: string,
    attachments: readonly Attachment[],
  ): Promise<void> {
    const added = await this.draft(taskId, session, {
      preamble: '',
      words,
      said: words,
      attachments,
      recap: false,
      described: false,
    });
    // Dismissed while its files were placed, or gone with its floor: nothing of it is kept.
    const task = this.journal.get(taskId);
    if (!task || task.status === 'closed') return;
    this.addUserEntry(taskId, text, attachments);
    const kept = this.unsent.get(taskId);
    this.unsent.set(
      taskId,
      kept
        ? {
            content: this.paragraphs(kept.content, added.content),
            bare: this.paragraphs(kept.bare, added.bare),
            ...this.together(kept, added),
          }
        : added,
    );
  }

  private addUserEntry(
    taskId: string,
    text: string,
    attachments: readonly Attachment[],
  ): string | undefined {
    const from = this.teamwork.originOf(text);
    return this.journal.addEntry(taskId, {
      kind: 'user',
      text,
      ...(attachments.length > 0
        ? { attachments: attachments.map((each) => this.attachmentRules.attachmentInfo(each)) }
        : {}),
      ...(from ? { from } : {}),
    });
  }

  /** What was kept for the person handing over, cut to what the user said: the next one has their own opening. */
  private keepOnlyUserWords(taskId: string): void {
    const kept = this.unsent.get(taskId);
    if (!kept) return;
    if (kept.bare.length === 0) this.unsent.delete(taskId);
    else this.unsent.set(taskId, { ...kept, content: kept.bare, recap: false });
  }

  /**
   * A turn that carried the recap failed: the next one opens a new session, which is told the recap, rather than resuming
   * one that may never have read it.
   */
  private startsOver(taskId: string): void {
    const { sessionId, ...rest } = this.journal.get(taskId)!;
    this.journal.save(rest);
  }

  private recapSent(taskId: string): void {
    const { recap, ...rest } = this.journal.get(taskId)!;
    if (recap !== undefined) this.journal.save(rest);
  }

  /**
   * Whether the task is still idle in the session its turn ran in once its checkpoint is kept: a task stopped, closed, shut
   * down or about to be rewritten while the checkpoint was taken starts no next turn.
   */
  private stillIdleIn(taskId: string, session: AgentSession): boolean {
    return (
      this.journal.get(taskId)!.status === 'idle' &&
      this.sessions.get(taskId) === session &&
      !this.rewrites.has(taskId)
    );
  }

  /**
   * Keeps the files as the turn left them, to rewind to; a sub-task works in its task's folder, so it keeps none, and a
   * turn whose entry was not added has nothing to rewind to.
   */
  private async checkpoint(taskId: string, entryId: string | undefined): Promise<void> {
    if (entryId === undefined || this.journal.get(taskId)!.parentTaskId) return;
    const place = this.taskLifecycle.placeOf(this.journal.get(taskId)!);
    const taking = this.checkpoints.take(place, this.workspaces.get(taskId)!, entryId);
    this.taking.set(taking, taskId);
    const [, failure] = await taking;
    this.taking.delete(taking);
    if (failure) return;
    const task = this.journal.get(taskId)!;
    this.journal.save({
      ...task,
      checkpoints: [...(task.checkpoints ?? []), { entryId, at: this.clock.now() }],
    });
  }

  /** The turn's tokens: added to the task, and to the ledger with whether the session had a turn before. */
  private counted(taskId: string, session: AgentSession, tokens: TurnTokens): void {
    const task = this.journal.get(taskId)!;
    this.journal.save({
      ...task,
      tokens: (task.tokens ?? 0) + tokens.total,
      cache: this.tokenCounts.withTurn(task.cache, tokens),
    });
    this.usage.record({
      floorId: task.floorId,
      subject: this.journal.usageSubjectOf(task),
      tokens,
      warm: this.warm.has(session),
      run: this.runOf(session),
    });
    this.warm.add(session);
  }

  /** The harness and model the session is on now, with the model's name when its harness gave one. */
  private runOf(session: AgentSession): UsageRun {
    const harnessId = this.harnessOf.get(session)!;
    const { currentModelId, models } = session.controls;
    if (!currentModelId) return { harnessId };
    const name = models.find((model) => model.id === currentModelId)?.name;
    return { harnessId, modelId: currentModelId, ...(name ? { modelName: name } : {}) };
  }

  /** A compaction of the task's context, in the ledger under the task its tokens count for. */
  private compacted(taskId: string, record: CompactionRecord): void {
    // Like the journal, a compaction that ends after its task was closed or removed is not counted.
    const task = this.journal.get(taskId);
    if (!task || task.status === 'closed') return;
    this.usage.recordCompaction({
      floorId: task.floorId,
      subject: this.journal.usageSubjectOf(task),
      record,
    });
  }

  /**
   * The prompt with its attachments: images inline when the agent takes them; other files, and images it does not take, in
   * the task's folder. One line tells the agent which label is which file and where it is. Attachments already kept are put
   * there again with the new ones, so that no name or label is used twice.
   */
  private async draft(
    taskId: string,
    session: AgentSession,
    { preamble, words, said, attachments, recap, described }: Parts,
  ): Promise<Draft> {
    const before = this.unsent.get(taskId)?.attachments ?? [];
    const all = [...before, ...attachments];
    const inline = session.acceptsImages
      ? all.filter((each) => this.attachmentRules.attachmentKind(each) === 'image')
      : [];
    const staged = all.filter((each) => !inline.includes(each));
    // Gone once the task is dismissed, while its prompt is put together: there is nowhere to place files.
    const folder = this.workspaces.get(taskId);
    const [paths, failure] =
      folder !== undefined && attachments.length > 0 && staged.length > 0
        ? await this.attachments.stage(folder, staged)
        : [[], undefined];
    if (failure)
      this.journal.record(taskId, { type: 'notice', severity: 'warning', text: failure.message });
    const where = (index: number) => paths?.[staged.indexOf(attachments[index]!)];
    const images = attachments
      .filter((each) => inline.includes(each))
      .map((each) => ({
        type: 'image' as const,
        mimeType: this.attachmentRules.imageMediaType(each),
        data: each.data,
      }));
    const composed = (text: string): PromptContent[] => [
      {
        type: 'text',
        text: this.attachmentRules.composeWithLegend(text, attachments, where, before),
      },
      ...images,
    ];
    const renumbered = (text: string) =>
      this.attachmentRules.numberedAfter(text, attachments, before);
    // What the user just said ends the words; a brief ahead of it has labels of its own.
    const ahead = said && words.endsWith(said) ? words.slice(0, -said.length) : '';
    const spoken = said.replace(`${STEER_PREFIX} `, '');
    return {
      content: composed(`${preamble}${ahead}${renumbered(words.slice(ahead.length))}`),
      bare: said || attachments.length > 0 ? composed(renumbered(said)) : [],
      attachments,
      recap,
      own:
        described || attachments.length > 0 || (spoken !== '' && !this.teamwork.originOf(spoken)),
    };
  }

  private async sendQueuedMessages(taskId: string): Promise<boolean> {
    const task = this.journal.get(taskId)!;
    if (task.queuedMessages.length === 0) {
      return false;
    }
    this.journal.save({ ...task, queuedMessages: [] });
    await this.followOn(taskId, task.queuedMessages.join('\n\n'), false);
    return true;
  }

  /**
   * The turn that follows one just ended: in the same session, or, when that one is due to be recycled, in a new one, so
   * the message reaches its person as they are now.
   */
  private async followOn(taskId: string, text: string, steered: boolean): Promise<void> {
    if (this.recycling.has(taskId)) {
      const followsOn = steered ? 'steered' : 'queued';
      await this.start(taskId, { kind: 'message', text, followsOn });
    } else await this.runTurn(taskId, text, steered ? `${STEER_PREFIX} ${text}` : text);
  }

  private async applyRunMode(
    taskId: string,
    reason: 'start' | 'change' | 'reset' = 'change',
  ): Promise<void> {
    const session = this.sessions.get(taskId);
    if (!session) {
      return;
    }
    const task = this.journal.get(taskId)!;
    const [context] = await this.contexts.resolve(task);
    if (!context) {
      return;
    }
    // Read anew: reports and an approved plan that came while the context resolved have moved the mode and the dial.
    const current = this.journal.get(taskId)!;
    const controls = this.taskLifecycle.controlsOf(current);
    // The harness runs in the mode that asks, so the office's dial and limits decide; plan first runs in plan mode until its
    // plan is approved, which clears the flag.
    const modeId = this.harnessRules.resolveModeId(
      context.harness,
      this.permissionPolicy.autonomyOf(current).planFirst ? 'plan' : 'manual',
      controls.modes,
    );
    if (reason === 'reset') {
      await this.keepAskingMode(taskId, session, modeId, controls.currentModeId);
      return;
    }
    if (!modeId || modeId === controls.currentModeId) {
      return;
    }
    // A harness with modes that cannot be set to the one that asks does not run: it would run without asking.
    if (reason === 'start') {
      await this.holdAskingMode(taskId, session, modeId, false);
      return;
    }
    const [, failure] = await session.setMode(modeId);
    if (!failure) {
      this.journal.record(taskId, { type: 'controls', controls: { currentModeId: modeId } });
    }
  }

  /**
   * The harness moved its own mode: the office puts it back to the mode that asks, trying twice. When it cannot, it stops the
   * task rather than let it run in a mode that does not ask. A harness with no mode that asks is said so once and left be.
   * Reports that arrive while a reset is under way add no second reset.
   */
  private async keepAskingMode(
    taskId: string,
    session: AgentSession,
    modeId: string | undefined,
    currentModeId: string | undefined,
  ): Promise<void> {
    if (modeId === undefined) {
      if (!this.unaskedTasks.has(taskId)) {
        this.unaskedTasks.add(taskId);
        this.journal.addEntry(taskId, {
          kind: 'notice',
          severity: 'warning',
          text: 'office:no-asking-mode',
        });
      }
      return;
    }
    if (modeId === currentModeId || this.modeResets.has(taskId)) {
      return;
    }
    await this.holdAskingMode(taskId, session, modeId, true);
  }

  /** Sets the mode that asks, and stops the task, saying so, when it cannot be kept there. */
  private async holdAskingMode(
    taskId: string,
    session: AgentSession,
    modeId: string,
    reset: boolean,
  ): Promise<void> {
    this.modeResets.add(taskId);
    try {
      if (await this.setAskingMode(taskId, session, modeId)) {
        this.journal.record(taskId, { type: 'controls', controls: { currentModeId: modeId } });
        if (reset)
          this.journal.addEntry(taskId, {
            kind: 'notice',
            severity: 'warning',
            text: 'office:mode-set-back',
          });
        return;
      }
      this.journal.addEntry(taskId, {
        kind: 'notice',
        severity: 'warning',
        text: 'office:mode-not-kept',
      });
      await this.stop(taskId);
    } finally {
      this.modeResets.delete(taskId);
      this.modeReports.delete(taskId);
    }
  }

  /** At most two tries: one fails when the harness refuses, or reports a mode other than the one set while it ran. */
  private async setAskingMode(
    taskId: string,
    session: AgentSession,
    modeId: string,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      this.modeReports.delete(taskId);
      const [, failure] = await session.setMode(modeId);
      const reported = this.modeReports.get(taskId);
      if (!failure && (reported === undefined || reported === modeId)) return true;
    }
    return false;
  }

  private fail(
    taskId: string,
    failure:
      | ConnectionFailure
      | TaskContextFailure
      | WorkspaceFailure
      | ChoiceFailure
      | { message: string },
  ): void {
    this.permissions.cancel(taskId);
    const info: TaskFailureInfo = isFailure(HarnessAuthenticationFailure)(failure)
      ? { reason: 'authentication', message: failure.message }
      : isFailure(ModelUnavailableFailure)(failure) || isFailure(EffortUnavailableFailure)(failure)
        ? { reason: 'model', message: failure.message }
        : 'message' in failure
          ? {
              reason: this.journal.get(taskId)!.status === 'starting' ? 'connection' : 'turn',
              message: failure.message,
            }
          : { reason: 'connection', message: this.prompts.describeContextFailure(failure) };
    const [failed] = this.taskLifecycle.taskFailed(
      this.journal.get(taskId)!,
      info,
      this.clock.now(),
    );
    if (failed) {
      this.journal.save(failed);
    }
    this.pump();
  }

  private async closeSession(taskId: string, session: AgentSession | undefined): Promise<void> {
    this.sessions.delete(taskId);
    this.workspaces.delete(taskId);
    this.recycling.delete(taskId);
    this.opened.delete(taskId);
    await session?.close();
  }
}
