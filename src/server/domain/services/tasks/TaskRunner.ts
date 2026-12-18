import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { UsageSource } from '#shared/contract/Usage';
import type { SessionControls } from '#shared/kernel/AgentActivity';
import {
  type Attachment,
  attachmentInfo,
  attachmentKind,
  composeWithLegend,
  imageMediaType,
} from '#shared/kernel/Attachments';
import type { CompactionRecord } from '#shared/kernel/Compaction';
import { ACCESS_OPTIONS, folderAccessQuestion, LEFT_OUT_NOTICE } from '#shared/kernel/FolderAccess';
import { officeToolsOf } from '#shared/kernel/OfficeTools';
import type { RunMode } from '#shared/kernel/RunMode';
import { type TurnTokens, withTurn } from '#shared/kernel/Tokens';
import { harnessIdOf } from '../../models/agent-type/AgentType';
import { HarnessAuthenticationFailure } from '../../models/harness/failures/HarnessAuthenticationFailure';
import { type Harness, resolveModeId } from '../../models/harness/Harness';
import { EffortUnavailableFailure } from '../../models/model/failures/EffortUnavailableFailure';
import { ModelUnavailableFailure } from '../../models/model/failures/ModelUnavailableFailure';
import { checkEffort, checkModel, modelFor } from '../../models/model/ModelChoice';
import type { OfficeSettings } from '../../models/office/OfficeSettings';
import { type Rule, type RulePlace, rulesBlock } from '../../models/rule/Rule';
import { isBusy, peopleWorking } from '../../models/staff/Staffing';
import { InvalidTaskTransitionFailure } from '../../models/task/failures/InvalidTaskTransitionFailure';
import { composeInstructions } from '../../models/task/Instructions';
import { autonomyOf } from '../../models/task/PermissionPolicy';
import {
  abandonTask,
  canRestart,
  changeRunMode,
  closeTask,
  contextStartedOver,
  controlsOf,
  handTaskOver,
  isActive,
  markStarting,
  ownFolder,
  type PermissionOption,
  sessionOpened,
  type Task,
  type TaskFailureInfo,
  taskCancelled,
  taskFailed,
  taskStopped,
  turnEnded,
  turnStarted,
  withCopy,
  withWorktree,
} from '../../models/task/Task';
import { originOf } from '../../models/teamwork/Teamwork';
import type { UsageSubject } from '../../models/usage/UsageEntry';
import { FolderAccessDeclinedFailure, FolderAccessFailure } from '../../models/workspace/FolderAccessFailure';
import { CopyTooLargeFailure } from '../../models/workspace/TaskCopy';
import { WorkspaceFailure } from '../../models/workspace/WorkspaceFailure';
import { worktreeName } from '../../models/workspace/Worktree';
import type {
  AgentRuntime,
  AgentSession,
  AgentTerminals,
  ConnectionFailure,
  PromptContent,
} from '../../ports/AgentRuntime';
import type { AttachmentStore } from '../../ports/AttachmentStore';
import type { Checkpoints } from '../../ports/Checkpoints';
import type { Clock } from '../../ports/System';
import type { CopyOptions, TaskCopies } from '../../ports/TaskCopies';
import type { TestBrowser, TestBrowsers } from '../../ports/TestBrowsers';
import type { ToolAccess } from '../../ports/ToolAccess';
import type { Worktrees } from '../../ports/Worktrees';
import type { TerminalOwner } from '../terminals/TaskTerminals';
import type { TokenRecorder } from '../usage/UsageLedger';
import type { PermissionDesk } from './PermissionDesk';
import type { TaskContext, TaskContextFailure, TaskContextResolver } from './TaskContextResolver';
import type { TaskJournal } from './TaskJournal';
import { describeContextFailure, noticeForStopReason, promptFor, type StartIntent } from './TaskPrompts';

/** How a steered message reaches the agent, which never sees the turn it cut short end. */
export const STEER_PREFIX = '[Added while you worked]';

export type SettingsProvider = { current(): OfficeSettings };

/** The rules a task follows now, read before each prompt so a changed rule applies from the next one. */
export type RuleSource = { forPlace(place: RulePlace): readonly Pick<Rule, 'kind' | 'title' | 'text' | 'limitOn'>[] };

/** What the floor has learned, as the block a task's first prompt starts with; it counts each use. */
export type NotebookSource = { open(task: Pick<Task, 'floorId'>): string };

/**
 * What the office does around the runner: finds a person for a task that waited in the queue for the first free one of its
 * type, and hears when a turn ended (a sub-task then reports back).
 */
export type QueueStaffer = {
  staffWaiting(task: Task): Promise<boolean>;
  turnEnded?(task: Task): Promise<void>;
};

/** Writes a floor's library into the folder its harness reads, as a task on that floor and harness starts. */
export type HarnessFolders = { sync(floorId: string, harness: Harness): Promise<unknown> };

/** A model or effort chosen for a person that their harness does not offer now. */
type ChoiceFailure = ModelUnavailableFailure | EffortUnavailableFailure;

/** Why a task gets no folder to work in: the folder could not be made, or the person chose to stop it. */
type FolderFailure = WorkspaceFailure | FolderAccessDeclinedFailure;

/** The efforts a session offers now, as a new model brings its own levels or none. */
function effortsOf(session: AgentSession): Partial<SessionControls> {
  const { efforts = [], currentEffortId } = session.controls;
  return { efforts, ...(currentEffortId ? { currentEffortId } : {}) };
}
export class TaskRunner {
  private readonly sessions = new Map<string, AgentSession>();
  /** Sessions that already had a turn: their later turns could read the prompt cache. */
  private readonly warm = new WeakSet<AgentSession>();
  private readonly stopRequests = new Set<string>();
  /** Tasks whose session closes when the turn running now ends, because their person changed. */
  private readonly recycling = new Set<string>();
  private readonly staffing = new Set<string>();
  private readonly unstaffed = new Set<string>();
  /** Tasks with a turn under way, ending included: their queued messages are theirs to send, not the dispatcher's. */
  private readonly turning = new Set<string>();
  /** Turns the user interrupted, with what they added when they steered. */
  private readonly interrupts = new Map<string, { readonly steer?: string }>();
  /** The folder each live session works in: where files sent to its agent go. */
  private readonly workspaces = new Map<string, string>();
  /** Checkpoints being taken: the office waits for them before it stops. */
  private readonly taking = new Set<Promise<unknown>>();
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
    private readonly settings: SettingsProvider,
    private readonly clock: Clock,
    private readonly staffer: QueueStaffer,
    private readonly tools: ToolAccess,
    private readonly worktrees: Worktrees,
    private readonly attachments: AttachmentStore,
    private readonly testBrowsers?: TestBrowsers,
    private readonly rules?: RuleSource,
    private readonly usage?: TokenRecorder,
    private readonly notebook?: NotebookSource,
    private readonly checkpoints?: Checkpoints,
    /** The terminals agents open through the protocol, on their floor; left out, agents get none. */
    private readonly terminals?: { forTask(owner: TerminalOwner): AgentTerminals },
    /** Copies of floors without git, one per task; left out, their tasks work in the floor's folder. */
    private readonly copies?: TaskCopies,
    /** Writes the floor's library into its harness folder as a task starts; left out, nothing is written there. */
    private readonly harnessFolders?: HarnessFolders,
  ) {}

  hasSession(taskId: string): boolean {
    return this.sessions.has(taskId);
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
    const alreadyWorking = task.staffId !== undefined && isBusy(task.staffId, tasks);
    return alreadyWorking || peopleWorking(tasks) + this.staffing.size < this.settings.current().maxWorking;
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
      const alreadyWorking = task.staffId !== undefined && isBusy(task.staffId, tasks);
      if (peopleWorking(tasks) + this.staffing.size >= maxWorking && !alreadyWorking) {
        return false;
      }
      if (task.staffId) {
        void this.start(task.id, { kind: 'first' });
      } else if (!this.staffing.has(task.id) && !this.unstaffed.has(task.id)) {
        this.staffing.add(task.id);
        void this.staffer.staffWaiting(task).then((staffed) => {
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
      .filter((task) => task.queuedMessages.length > 0 && (task.status === 'idle' || canRestart(task)))
      .filter((task) => !this.turning.has(task.id))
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

  async start(taskId: string, intent: StartIntent): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const task = this.journal.get(taskId)!;
    if (this.closed) {
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'start'));
    }
    const [starting, failure] = markStarting(task, this.clock.now());
    if (failure) {
      return Fail(failure);
    }
    const previousSessionId = starting.sessionId;
    const pending = this.open(starting);
    this.opening.add(pending);
    const opened = await pending;
    this.opening.delete(pending);
    if (!opened) {
      return Ok(undefined);
    }
    const { session, live } = opened;
    const resumedContext = live || session.resumed;
    if (previousSessionId && !resumedContext) {
      this.journal.record(taskId, { type: 'notice', severity: 'warning', text: 'office:session-not-resumed' });
    }
    if (!resumedContext && this.journal.get(taskId)!.usage) this.journal.change(taskId, contextStartedOver);
    await this.applyRunMode(taskId);
    // Dismissed while its run mode was set: the task is closed and its session gone, so no turn starts.
    if (this.journal.get(taskId)!.status === 'closed') {
      this.stopRequests.delete(taskId);
      return Ok(undefined);
    }
    // Stopped while its run mode was set: its session closes and no turn starts.
    if (this.stopRequests.delete(taskId)) {
      await this.closeSession(taskId, session);
      return Ok(undefined);
    }
    const opening = promptFor(starting, intent, resumedContext);
    // After a rewind the new session starts from a recap of the conversation up to there; it is said once.
    const recap = resumedContext ? '' : (starting.recap ?? '');
    if (starting.recap) {
      const { recap: _recap, ...rest } = this.journal.get(taskId)!;
      this.journal.save(rest);
    }
    await this.runTurn(taskId, opening, `${recap}${opening}`, true);
    return Ok(undefined);
  }

  async send(taskId: string, text: string): Promise<void> {
    await this.runTurn(taskId, text);
  }

  /**
   * Cancels what the person is doing now; the task stays with them, idle and ready for the next message. With `steer`, that
   * message goes at once: ACP has no way to add to a running turn, so the turn ends and a new one starts with it.
   */
  async interrupt(taskId: string, steer?: string): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const task = this.journal.get(taskId)!;
    const session = this.sessions.get(taskId);
    if ((task.status !== 'working' && task.status !== 'waiting') || !session) {
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'interrupt'));
    }
    this.interrupts.set(taskId, steer === undefined ? {} : { steer });
    this.permissions.cancel(taskId);
    await session.cancel();
    return Ok(undefined);
  }

  async stop(taskId: string): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const task = this.journal.get(taskId)!;
    if (task.status === 'working' || task.status === 'waiting') {
      this.stopRequests.add(taskId);
      this.permissions.cancel(taskId);
      await this.sessions.get(taskId)?.cancel();
      return Ok(undefined);
    }
    const [stopped, failure] = taskStopped(task, this.clock.now());
    if (failure) {
      return Fail(failure);
    }
    if (task.status === 'starting') {
      this.stopRequests.add(taskId);
    }
    this.journal.save(stopped);
    this.pump();
    return Ok(undefined);
  }

  async close(taskId: string): Promise<Result<void, InvalidTaskTransitionFailure>> {
    const [closed, failure] = closeTask(this.journal.get(taskId)!, this.clock.now());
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
    if (isActive(task)) {
      this.stopRequests.add(taskId);
      this.permissions.cancel(taskId);
    }
    const closed = abandonTask(task, this.clock.now());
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
    const harnessId = harnessIdOf(agentType, this.settings.current().officeHarnessId);
    const [queued, failure] = handTaskOver(
      this.journal.get(taskId)!,
      { id: agentType.id, harnessId },
      this.clock.now(),
    );
    if (failure) return Fail(failure);
    this.journal.save(queued);
    await this.closeSession(taskId, this.sessions.get(taskId));
    this.pump();
    return Ok(undefined);
  }

  /** Closes the task's session, if it has one: its next message starts a new one. */
  async forget(taskId: string): Promise<void> {
    await this.closeSession(taskId, this.sessions.get(taskId));
  }

  /**
   * Saves the closed task and lets go of what it held: its session, its office tools, its attachments, its worktree and its
   * copy (whose changes were accepted by now, or let go).
   */
  private async release(closed: Task): Promise<void> {
    const taskId = closed.id;
    this.journal.save(closed);
    await this.closeSession(taskId, this.sessions.get(taskId));
    this.tools.revoke(taskId);
    await this.testBrowsers?.close(taskId);
    await this.attachments.discard(taskId);
    await this.checkpoints?.drop(taskId);
    // The branch stays; git keeps a worktree with changes nobody committed, and so does the office.
    if (closed.worktree) await this.worktrees.remove(closed.worktree);
    const [, copyFailure] = closed.copy && this.copies ? await this.copies.remove(closed.copy) : [];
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
    for (const task of this.journal.all()) {
      const session = this.sessions.get(task.id);
      if (task.staffId !== staffId || !session) continue;
      if (task.status === 'idle' || task.status === 'stopped') await this.closeSession(task.id, session);
      else this.recycling.add(task.id);
    }
  }

  private async recycleIfAsked(taskId: string, session: AgentSession): Promise<void> {
    if (this.recycling.has(taskId)) await this.closeSession(taskId, session);
  }

  async setRunMode(taskId: string, runMode: RunMode): Promise<void> {
    this.journal.save(changeRunMode(this.journal.get(taskId)!, runMode, this.clock.now()));
    await this.applyRunMode(taskId);
  }

  async setModel(taskId: string, modelId: string): Promise<void> {
    const session = this.sessions.get(taskId);
    if (!session) {
      return;
    }
    const [, failure] = await session.setModel(modelId);
    if (!failure) {
      this.journal.record(taskId, { type: 'controls', controls: { currentModelId: modelId, ...effortsOf(session) } });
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
    for (const task of this.journal.all().filter(isActive)) {
      this.stopRequests.add(task.id);
      this.permissions.cancel(task.id);
      this.journal.save(taskStopped(task, this.clock.now())[0]!);
    }
    // A task still opening its session is stopped now: it closes that session once it opens.
    await Promise.all([...this.opening]);
    await Promise.all([...this.sessions.entries()].map(([taskId, session]) => this.closeSession(taskId, session)));
    await this.testBrowsers?.closeAll();
    await Promise.all([...this.taking]);
  }

  /** The task's own test browser, when its agent type uses one; a task whose browser cannot start runs without. */
  private async testBrowserFor(task: Task, context: TaskContext): Promise<TestBrowser | undefined> {
    if (!this.testBrowsers || !officeToolsOf(context.agentType).includes('browser')) return undefined;
    const [browser, failure] = await this.testBrowsers.open(task.id);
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
   * Opens the task's session, or keeps the one it has: none when it cannot open, or when the task was stopped while it
   * opened, whose session then closes.
   */
  private async open(starting: Task): Promise<{ readonly session: AgentSession; readonly live: boolean } | undefined> {
    const taskId = starting.id;
    this.journal.save(starting);
    await this.journal.transcript(taskId);
    const live = this.sessions.get(taskId);
    const [session, connectionFailure] = live ? Ok(live) : await this.connect(starting);
    // Stopped while it waited on a question about its folder, or the person chose to stop it there.
    if (connectionFailure instanceof FolderAccessDeclinedFailure) {
      this.stopRequests.delete(taskId);
      const stop = connectionFailure.cancelled ? taskCancelled : taskStopped;
      const [stopped] = stop(this.journal.get(taskId)!, this.clock.now());
      if (stopped) this.journal.save(stopped);
      this.pump();
      return undefined;
    }
    if (connectionFailure) {
      this.fail(taskId, connectionFailure);
      return undefined;
    }
    if (this.stopRequests.delete(taskId)) {
      await this.closeSession(taskId, session);
      return undefined;
    }
    this.sessions.set(taskId, session);
    this.journal.save(sessionOpened(this.journal.get(taskId)!, session.id, session.controls, this.clock.now())[0]!);
    return { session, live: Boolean(live) };
  }

  private async connect(
    task: Task,
  ): Promise<Result<AgentSession, ConnectionFailure | TaskContextFailure | FolderFailure | ChoiceFailure>> {
    const [context, contextFailure] = await this.contexts.resolve(task);
    if (contextFailure) {
      return Fail(contextFailure);
    }
    const [cwd, workspaceFailure] = await this.workspaceFor(task, context);
    if (workspaceFailure) {
      return Fail(workspaceFailure);
    }
    this.workspaces.set(task.id, cwd);
    const { harness } = context;
    // Best-effort, so the folder shows the floor's skills and agents; a task runs whether or not the write lands.
    if (this.harnessFolders) {
      await this.harnessFolders.sync(task.floorId, harness).catch(() => undefined);
    }
    const modelId = modelFor(context.member.modelId, harness.tierMap);
    const tools = this.tools.grant(task.id);
    const browser = await this.testBrowserFor(task, context);
    const instructions = composeInstructions({ ...context, teamwork: this.settings.current().teamwork });
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd,
      instructions: browser ? `${instructions}\n\n${browser.guide}` : instructions,
      listener: {
        onActivity: (activity) => {
          this.journal.record(task.id, activity);
          if (activity.type === 'compaction') this.compacted(task.id, activity.record);
        },
        onPermission: (request) => this.permissions.ask(task.id, request),
      },
      ...(task.sessionId ? { resumeSessionId: task.sessionId } : {}),
      ...(tools ? { tools } : {}),
      ...(browser ? { servers: [browser.server] } : {}),
      // A type whose people may not run commands gets no terminals.
      ...(this.terminals && context.agentType.mayRun !== false
        ? {
            terminals: this.terminals.forTask({
              floorId: task.floorId,
              taskId: task.id,
              name: context.member.name,
              cwd,
            }),
          }
        : {}),
    });
    if (failure) {
      if (browser) await this.testBrowsers?.close(task.id);
      return Fail(failure);
    }
    if (modelId && modelId !== session.controls.currentModelId) {
      const [, unavailable] = checkModel(modelId, session.controls.models);
      if (unavailable) {
        await session.close();
        return Fail(unavailable);
      }
      await session.setModel(modelId);
    }
    const effort = context.member.effort;
    const efforts = session.controls.efforts ?? [];
    // A harness or model that offers no effort runs on its own; one that offers them runs the person's.
    if (effort && efforts.length > 0 && effort !== session.controls.currentEffortId) {
      const [, unavailable] = checkEffort(effort, efforts);
      if (unavailable) {
        await session.close();
        return Fail(unavailable);
      }
      await session.setEffort(effort);
    }
    return Ok(session);
  }

  /**
   * Where the task works: its worktree on a git floor, or its copy on a floor without git, made the first time it starts;
   * else the floor's folder, where a session that moved in stays, and so does a task whose copy would be too large or that
   * already began there.
   */
  private async workspaceFor(task: Task, { floor, member }: TaskContext): Promise<Result<string, FolderFailure>> {
    const own = ownFolder(task);
    if (own) return Ok(own);
    // A sub-task works in its task's folder: the task's worktree or copy, or the floor's folder.
    if (task.parentTaskId) return Ok(ownFolder(this.journal.get(task.parentTaskId)) ?? floor.path);
    // A session that moved in from outside goes on where it began.
    if (task.movedIn || task.inPlace) return Ok(floor.path);
    if (floor.git) return this.worktreeFor(task, floor.path, worktreeName(member.name, task.id), floor.git.baseBranch);
    if (!this.copies || task.turns > 0) return Ok(floor.path);
    return this.copyFor(task, this.copies, floor.path);
  }

  /** The task's own worktree; when the office may not make it beside the floor's folder, the person says what to do. */
  private async worktreeFor(
    task: Task,
    folder: string,
    name: ReturnType<typeof worktreeName>,
    baseBranch: string | undefined,
  ): Promise<Result<string, FolderFailure>> {
    const [worktree, failure] = await this.worktrees.create(folder, name, baseBranch);
    if (failure instanceof FolderAccessFailure) {
      return this.askForAccess(task, failure, folder, {
        retry: () => this.worktreeFor(task, folder, name, baseBranch),
      });
    }
    if (failure) return Fail(failure);
    this.journal.change(task.id, (current) => withWorktree(current, worktree, this.clock.now()));
    return Ok(worktree.path);
  }

  /** The task's own copy of the floor's folder; when the office may not read some of it, the person says what to do. */
  private async copyFor(
    task: Task,
    copies: TaskCopies,
    folder: string,
    options: CopyOptions = {},
  ): Promise<Result<string, FolderFailure>> {
    const [copy, failure] = await copies.create(task.id, folder, options);
    if (failure instanceof CopyTooLargeFailure) return this.workInPlace(task, folder, failure);
    if (failure instanceof FolderAccessFailure) {
      return this.askForAccess(task, failure, folder, {
        retry: () => this.copyFor(task, copies, folder),
        leaveOut: () => this.copyFor(task, copies, folder, { leaveOut: true }),
      });
    }
    if (failure) return Fail(failure);
    this.journal.change(task.id, (current) => withCopy(current, copy, this.clock.now()));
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
    const access = folderAccessQuestion(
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
    const offered: PermissionOption[] = [{ id: ACCESS_OPTIONS.retry, name: 'Try again', kind: 'allow_once' }];
    const handlers = new Map<string, () => Promise<Result<string, FolderFailure>>>([
      [ACCESS_OPTIONS.retry, ways.retry],
    ]);
    if (ways.leaveOut) {
      offered.push({ id: ACCESS_OPTIONS.leaveOut, name: 'Leave them out of the copy', kind: 'allow_once' });
      handlers.set(ACCESS_OPTIONS.leaveOut, ways.leaveOut);
    }
    if (!task.race) {
      offered.push({ id: ACCESS_OPTIONS.inPlace, name: 'Work in the folder directly', kind: 'allow_once' });
      handlers.set(ACCESS_OPTIONS.inPlace, inPlace);
    }
    offered.push({ id: ACCESS_OPTIONS.cancel, name: 'Cancel', kind: 'reject_once' });
    const decision = await this.permissions.ask(task.id, {
      id: `folder-access-${task.id}-${++this.accessAsks}`,
      title: need.need
        ? `Cubo may not make the task's folder in ${folder}`
        : `Cubo may not read ${count} ${count === 1 ? 'path' : 'paths'} in ${folder}`,
      detail: [...access.paths, ...(access.more > 0 ? [`and ${access.more} more`] : [])].join('\n'),
      options: offered,
      question: true,
      access,
    });
    // Cancel, or the question withdrawn as the task stopped: the task stops. Cancel says the person stopped it, so the
    // transcript never reads as if the office had.
    const chosen = decision.outcome === 'selected' ? handlers.get(decision.optionId) : undefined;
    if (chosen) return chosen();
    const cancelled = decision.outcome === 'selected';
    if (cancelled) {
      this.journal.addEntry(task.id, { kind: 'notice', severity: 'info', text: 'office:access-cancelled' });
    }
    return Fail(new FolderAccessDeclinedFailure(folder, cancelled));
  }

  /**
   * The floor's folder is too large to copy: the task works in it, as tasks did before copies, and says so. The attempts of
   * a race cannot share it, so one of them fails instead.
   */
  private workInPlace(task: Task, folder: string, tooLarge: CopyTooLargeFailure): Result<string, WorkspaceFailure> {
    const size = `${tooLarge.files} files, ${Math.round(tooLarge.bytes / 1024 / 1024)} MB`;
    if (task.race) {
      return Fail(new WorkspaceFailure(`The floor's folder is too large to copy for a race (over ${size}).`));
    }
    this.journal.change(task.id, (current) => ({ ...current, inPlace: true }));
    this.journal.addEntry(task.id, {
      kind: 'notice',
      severity: 'warning',
      text: `The floor's folder is too large to copy (over ${size}): this task works in it directly, alongside the others.`,
    });
    return Ok(folder);
  }

  /** A turn; the session's first one (`opening`) also starts with the floor's notebook. */
  private async runTurn(taskId: string, text: string, prompt = text, opening = false): Promise<void> {
    this.turning.add(taskId);
    let ended = false;
    try {
      ended = await this.takeTurn(taskId, text, prompt, opening);
    } finally {
      this.turning.delete(taskId);
    }
    if (ended) this.pump();
  }

  /** One turn, and the turns its queued messages or a steer start. Whether it ended here, so the office moves on. */
  private async takeTurn(taskId: string, text: string, prompt: string, opening: boolean): Promise<boolean> {
    const session = this.sessions.get(taskId)!;
    this.journal.save(turnStarted(this.journal.get(taskId)!, this.clock.now())[0]!);
    const attachments = await this.attachments.take(taskId);
    const from = originOf(text);
    const entryId = this.journal.addEntry(taskId, {
      kind: 'user',
      text,
      ...(attachments.length > 0 ? { attachments: attachments.map(attachmentInfo) } : {}),
      ...(from ? { from } : {}),
    });
    const rules = this.rules?.forPlace(this.journal.get(taskId)!) ?? [];
    const notebook = opening ? (this.notebook?.open(this.journal.get(taskId)!) ?? '') : '';
    const content = await this.promptContent(taskId, session, `${notebook}${rulesBlock(rules)}${prompt}`, attachments);
    const [end, failure] = await session.prompt(content);
    if (!failure && end.tokens) this.counted(taskId, session, end.tokens);
    const task = this.journal.get(taskId)!;
    const stopRequested = this.stopRequests.delete(taskId);
    const interrupted = this.interrupts.get(taskId);
    this.interrupts.delete(taskId);
    // Dismissed while it worked: the task is closed and its session gone, so how the turn ended no longer matters.
    if (task.status === 'closed') return false;
    if (failure) {
      this.fail(taskId, failure);
      await this.closeSession(taskId, session);
    } else if (interrupted && !stopRequested) {
      this.journal.save(turnEnded(task, this.clock.now())[0]!);
      this.journal.record(taskId, { type: 'notice', severity: 'info', text: 'office:turn-interrupted' });
      await this.checkpoint(taskId, entryId);
      if (interrupted.steer !== undefined && this.stillIdleIn(taskId, session)) {
        await this.runTurn(taskId, interrupted.steer, `${STEER_PREFIX} ${interrupted.steer}`);
        return false;
      }
      await this.recycleIfAsked(taskId, session);
    } else if (end.stopReason === 'cancelled' || stopRequested) {
      // A shutdown already stopped the task, or it failed, while this turn ran: there is nothing left to stop.
      const [stopped] = taskStopped(task, this.clock.now());
      if (stopped) this.journal.save(stopped);
      await this.recycleIfAsked(taskId, session);
    } else {
      this.journal.save(turnEnded(task, this.clock.now())[0]!);
      const notice = noticeForStopReason(end.stopReason);
      if (notice) {
        this.journal.record(taskId, { type: 'notice', severity: 'warning', text: notice });
      }
      await this.checkpoint(taskId, entryId);
      if (this.stillIdleIn(taskId, session) && (await this.sendQueuedMessages(taskId))) {
        return false;
      }
      await this.recycleIfAsked(taskId, session);
      // Stopped, closed or shut down while the checkpoint was kept: whatever ended the task already freed its place, so
      // the turn neither ends for the staffer nor pumps. A task still idle whose session was closed meanwhile (its person
      // changed, or it was rewound) still ends its turn: its report goes out and its place is freed.
      if (this.closed || this.journal.get(taskId)!.status !== 'idle') return false;
      await this.staffer.turnEnded?.(this.journal.get(taskId)!);
    }
    return true;
  }

  /**
   * Whether the task is still idle in the session its turn ran in once its checkpoint is kept: a task stopped, closed or shut
   * down while the checkpoint was taken starts no next turn.
   */
  private stillIdleIn(taskId: string, session: AgentSession): boolean {
    return this.journal.get(taskId)!.status === 'idle' && this.sessions.get(taskId) === session;
  }

  /** Keeps the files as the turn left them, to rewind to; a sub-task works in its task's folder, so it keeps none. */
  private async checkpoint(taskId: string, entryId: string): Promise<void> {
    if (!this.checkpoints || this.journal.get(taskId)!.parentTaskId) return;
    const taking = this.checkpoints.take(taskId, this.workspaces.get(taskId)!, entryId);
    this.taking.add(taking);
    const [, failure] = await taking;
    this.taking.delete(taking);
    if (failure) return;
    const task = this.journal.get(taskId)!;
    this.journal.save({ ...task, checkpoints: [...(task.checkpoints ?? []), { entryId, at: this.clock.now() }] });
  }

  /** The turn's tokens: added to the task, and to the ledger with whether the session had a turn before. */
  private counted(taskId: string, session: AgentSession, tokens: TurnTokens): void {
    const task = this.journal.get(taskId)!;
    this.journal.save({ ...task, tokens: (task.tokens ?? 0) + tokens.total, cache: withTurn(task.cache, tokens) });
    this.usage?.record({ floorId: task.floorId, subject: this.subjectOf(task), tokens, warm: this.warm.has(session) });
    this.warm.add(session);
  }

  /** A compaction of the task's context, in the ledger under the task its tokens count for. */
  private compacted(taskId: string, record: CompactionRecord): void {
    // Like the journal, a compaction that ends after its task was closed or removed is not counted.
    const task = this.journal.get(taskId);
    if (!task || task.status === 'closed') return;
    this.usage?.recordCompaction?.({ floorId: task.floorId, subject: this.subjectOf(task), record });
  }

  private subjectOf(task: Task): UsageSubject {
    return {
      kind: this.sourceOf(task),
      id: task.id,
      title: task.title,
      agentTypeId: task.agentTypeId,
      ...(task.staffId ? { staffId: task.staffId } : {}),
    };
  }

  /**
   * Which source a task's tokens count against on the Usage page: an automation that loops, an app whose lead was asked,
   * or a plain task. A sub-task counts with the work it is part of, so it follows the task at the root of its chain.
   */
  private sourceOf(task: Task): UsageSource {
    const root = this.rootTask(task);
    if (root.repeat) return 'automation';
    if (root.startedByApp) return 'app';
    return 'task';
  }

  /** The task at the top of a chain of sub-tasks: a task is its own root. */
  private rootTask(task: Task): Task {
    let root = task;
    while (root.parentTaskId) {
      const parent = this.journal.get(root.parentTaskId);
      if (!parent) break;
      root = parent;
    }
    return root;
  }

  /**
   * The prompt with its attachments: images inline when the agent takes them; other files, and images it does not take, in
   * the task's folder. One line tells the agent which label is which file and where it is.
   */
  private async promptContent(
    taskId: string,
    session: AgentSession,
    text: string,
    attachments: readonly Attachment[],
  ): Promise<PromptContent[]> {
    const inline = session.acceptsImages ? attachments.filter((each) => attachmentKind(each) === 'image') : [];
    const staged = attachments.filter((each) => !inline.includes(each));
    const [paths, failure] =
      staged.length > 0 ? await this.attachments.stage(this.workspaces.get(taskId)!, staged) : [[], undefined];
    if (failure) this.journal.record(taskId, { type: 'notice', severity: 'warning', text: failure.message });
    const where = (index: number) => paths?.[staged.indexOf(attachments[index]!)];
    return [
      { type: 'text', text: composeWithLegend(text, attachments, where) },
      ...inline.map((each) => ({ type: 'image' as const, mimeType: imageMediaType(each), data: each.data })),
    ];
  }

  private async sendQueuedMessages(taskId: string): Promise<boolean> {
    const task = this.journal.get(taskId)!;
    if (task.queuedMessages.length === 0) {
      return false;
    }
    this.journal.save({ ...task, queuedMessages: [] });
    await this.runTurn(taskId, task.queuedMessages.join('\n\n'));
    return true;
  }

  private async applyRunMode(taskId: string): Promise<void> {
    const session = this.sessions.get(taskId);
    if (!session) {
      return;
    }
    const task = this.journal.get(taskId)!;
    const [context] = await this.contexts.resolve(task);
    if (!context) {
      return;
    }
    const controls = controlsOf(task);
    // The harness runs in the mode that asks, so the office's dial and limits decide; plan first starts in plan mode.
    const modeId = resolveModeId(context.harness, autonomyOf(task).planFirst ? 'plan' : 'manual', controls.modes);
    if (!modeId || modeId === controls.currentModeId) {
      return;
    }
    const [, failure] = await session.setMode(modeId);
    if (!failure) {
      this.journal.record(taskId, { type: 'controls', controls: { currentModeId: modeId } });
    }
  }

  private fail(
    taskId: string,
    failure: ConnectionFailure | TaskContextFailure | WorkspaceFailure | ChoiceFailure | { message: string },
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
          : { reason: 'connection', message: describeContextFailure(failure) };
    const [failed] = taskFailed(this.journal.get(taskId)!, info, this.clock.now());
    if (failed) {
      this.journal.save(failed);
    }
    this.pump();
  }

  private async closeSession(taskId: string, session: AgentSession | undefined): Promise<void> {
    this.sessions.delete(taskId);
    this.workspaces.delete(taskId);
    this.recycling.delete(taskId);
    await session?.close();
  }
}
