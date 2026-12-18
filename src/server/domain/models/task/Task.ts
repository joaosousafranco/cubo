import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type {
  AgentActivity,
  PlanItem,
  SessionControls,
  TaskDoing,
  ToolKind,
  Usage,
} from '#shared/kernel/AgentActivity';
import type { AutonomyLevels } from '#shared/kernel/Autonomy';
import { type CompactionRecord, keepCompaction } from '#shared/kernel/Compaction';
import type { FolderAccessQuestion } from '#shared/kernel/FolderAccess';
import type { TaskPlaybook } from '#shared/kernel/Playbooks';
import type { TaskRace, TurnCheckpoint } from '#shared/kernel/Rewind';
import type { RunMode } from '#shared/kernel/RunMode';
import type { PromptCache } from '#shared/kernel/Tokens';
import { shortName } from '../oracle/Naming';
import type { ReplyQuestion } from '../oracle/TurnReading';
import type { TaskCopy } from '../workspace/TaskCopy';
import type { Worktree } from '../workspace/Worktree';
import { InvalidTaskFailure } from './failures/InvalidTaskFailure';
import { InvalidTaskTransitionFailure } from './failures/InvalidTaskTransitionFailure';
import type { Following, TaskOutcome, TaskReview } from './Review';
import { repeatAfterTurn, type TaskRepeat } from './TaskRepeat';

export const MAX_TITLE_LENGTH = 80;

export type TaskStatus = 'queued' | 'starting' | 'working' | 'waiting' | 'idle' | 'stopped' | 'failed' | 'closed';

export type PermissionOptionKind = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';

export type PermissionOption = {
  readonly id: string;
  readonly name: string;
  readonly kind: PermissionOptionKind;
  /** The choice the agent's question recommends; set on one option of a question at most. */
  readonly recommended?: boolean;
};

export type PermissionRequest = {
  readonly id: string;
  readonly title: string;
  readonly toolKind?: ToolKind;
  readonly detail?: string;
  /** The files it would touch, as the agent gave them. */
  readonly paths?: readonly string[];
  readonly options: readonly PermissionOption[];
  readonly requestedAt: string;
  /** Not a permission: the agent asks the user to pick one of the options. Always the user's to answer. */
  readonly question?: boolean;
  /** The office asks what to do about paths of the floor's folder it may not use, as it prepares the task's folder. */
  readonly access?: FolderAccessQuestion;
  /** Asked before the task's session opened: once answered, the task goes on starting. */
  readonly beforeSession?: true;
};

export type TaskFailureReason = 'authentication' | 'connection' | 'turn' | 'model';

export type TaskFailureInfo = {
  readonly reason: TaskFailureReason;
  readonly message: string;
};

export type Task = {
  readonly id: string;
  readonly floorId: string;
  /** Nobody yet: the task waits in the queue for the first person of its agent type to be free, or for a hire. */
  readonly staffId?: string;
  readonly agentTypeId: string;
  readonly harnessId: string;
  readonly title: string;
  readonly prompt: string;
  readonly runMode: RunMode;
  /** Levels of the floor's own dial, when it was custom as the task started; left out, its run mode's preset. */
  readonly levels?: AutonomyLevels;
  /** Whether it shows its plan before starting; left out, only in the plan run mode. */
  readonly planFirst?: boolean;
  /**
   * Once its person is done, asks nothing and the checks pass, the office accepts the work without asking the user;
   * left out, the user decides.
   */
  readonly finishOnItsOwn?: boolean;
  readonly status: TaskStatus;
  readonly sessionId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly closedAt?: string;
  readonly turns: number;
  readonly pendingPermission?: PermissionRequest;
  readonly queuedMessages: readonly string[];
  readonly plan: readonly PlanItem[];
  readonly usage?: Usage;
  /** Every turn's tokens added up, as its agent reported them. */
  readonly tokens?: number;
  /** The prompt cache over every turn: input read from it, of all the input sent. */
  readonly cache?: PromptCache;
  readonly controls?: SessionControls;
  readonly failure?: TaskFailureInfo;
  /** When the office stopped the task by shutting down while it ran: the user is offered to restart it. Gone once it starts. */
  readonly interruptedAt?: string;
  /** When the person stopped the task by cancelling a question the office asked before it could start. Gone once it starts. */
  readonly cancelledAt?: string;
  /** On a git floor: the task's own checkout, kept until the task closes. */
  readonly worktree?: Worktree;
  /** On a floor without git: the task's own copy of the floor's folder, kept until the task closes. */
  readonly copy?: TaskCopy;
  /** On a floor without git, a task works in the floor's folder when its copy would be too large. */
  readonly inPlace?: true;
  /** A sub-task: part of this task, given to a colleague. It works in that task's folder and reports back to it. */
  readonly parentTaskId?: string;
  /**
   * A sub-task whose person the task's lead dismissed: they no longer belong to the task and go to the lounge. Until then a
   * helper keeps their desk while the task is open, even after their part reported.
   */
  readonly dismissedAt?: string;
  /** When the user made the queued task the next to start, whatever its floor; gone once it starts. */
  readonly prioritisedAt?: string;
  /** The office asked its lead, once, to share the task out, after a turn they did alone, giving nothing out. */
  readonly sharingAsked?: true;
  /** A task of the user's own that another task's person started, when the office split the user's request. */
  readonly startedFrom?: string;
  /** The app whose lead this task was handed to: its tokens count against the app on the Usage page. */
  readonly startedByApp?: string;
  /** The turn ended asking the user: the questions the office read in the reply. The next turn clears them. */
  readonly needsReply?: readonly ReplyQuestion[];
  /** What its person is doing now, while it works: typing, reading, running a command, in a browser, thinking. */
  readonly doing?: TaskDoing;
  /** The operation its person is on now, while it works, as their harness names its latest tool call. */
  readonly operation?: string;
  /** The office is compacting its session's context. */
  readonly compacting?: true;
  /** The office's latest compactions of its context, the newest last. */
  readonly compactions?: readonly CompactionRecord[];
  /** Set when its person decided to repeat it: the office sends the instruction back after each turn. */
  readonly repeat?: TaskRepeat;
  /** The turn ended with the work done: a packet for the user to review. The next turn, or closing, clears it. */
  readonly review?: TaskReview;
  /** A pull request the office follows until its branch reaches the base. */
  readonly following?: Following;
  /** How the work ended, once it did: delivered, kept as a branch, or dropped. */
  readonly outcome?: TaskOutcome;
  /** The playbook it follows: its steps, the one under way and what was done. */
  readonly playbook?: TaskPlaybook;
  /** The files as each turn left them, to rewind to; the oldest first. */
  readonly checkpoints?: readonly TurnCheckpoint[];
  /** One of a race's attempts at the same work, each in its own worktree. */
  readonly race?: TaskRace;
  /** What happened before a rewind, for the next session to start from: the old one heard more. */
  readonly recap?: string;
  /** How often the user stepped in: a message, a steer, an answer, an interrupt, a rewind or a playbook gate. */
  readonly touches?: number;
  /** How often the user sent the work back from review. */
  readonly reviewRounds?: number;
  /** A session started outside the office moved in as this task: it keeps working in the floor's folder, where it began. */
  readonly movedIn?: true;
};

const ACTIVE: readonly TaskStatus[] = ['starting', 'working', 'waiting'];

export function isActive(task: Task): boolean {
  return ACTIVE.includes(task.status);
}

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return task.status !== 'closed';
}

export function canRestart(task: Task): boolean {
  return task.status === 'stopped' || task.status === 'failed';
}

export function titleFrom(prompt: string): string {
  const line = prompt.trim().split('\n', 1)[0]!.trim();
  return line.length <= MAX_TITLE_LENGTH ? line : `${line.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}

export function createTask(input: {
  id: string;
  floorId: string;
  staffId?: string;
  agentTypeId: string;
  harnessId: string;
  prompt: string;
  runMode: RunMode;
  now: string;
  parentTaskId?: string;
  startedFrom?: string;
  startedByApp?: string;
  levels?: AutonomyLevels;
  planFirst?: boolean;
  finishOnItsOwn?: boolean;
}): Result<Task, InvalidTaskFailure> {
  const prompt = input.prompt.trim();
  if (prompt.length === 0) {
    return Fail(new InvalidTaskFailure('A task needs a prompt.'));
  }
  return Ok({
    id: input.id,
    floorId: input.floorId,
    ...(input.staffId ? { staffId: input.staffId } : {}),
    agentTypeId: input.agentTypeId,
    harnessId: input.harnessId,
    title: titleFrom(prompt),
    prompt,
    runMode: input.runMode,
    status: 'queued',
    createdAt: input.now,
    updatedAt: input.now,
    turns: 0,
    queuedMessages: [],
    plan: [],
    ...(input.parentTaskId ? { parentTaskId: input.parentTaskId } : {}),
    ...(input.startedFrom ? { startedFrom: input.startedFrom } : {}),
    ...(input.startedByApp ? { startedByApp: input.startedByApp } : {}),
    ...(input.levels ? { levels: input.levels } : {}),
    ...(input.planFirst ? { planFirst: true } : {}),
    ...(input.finishOnItsOwn ? { finishOnItsOwn: true } : {}),
  });
}

/** Part of another task, given to a colleague. */
export function isSubTask(task: Pick<Task, 'parentTaskId'>): boolean {
  return task.parentTaskId !== undefined;
}

/** A task waiting for the first free person of its type gets one. */
export function assignTask(task: Task, staffId: string, now: string): Task {
  return { ...task, staffId, updatedAt: now };
}

/** The short name the office inferred from the prompt replaces the title taken from its first line. */
export function giveName(task: Task, name: string, now: string): Result<Task, InvalidTaskFailure> {
  const title = shortName(name);
  if (title.length === 0) {
    return Fail(new InvalidTaskFailure('A task name needs at least one word.'));
  }
  return Ok({ ...task, title, updatedAt: now });
}

type Transition = Result<Task, InvalidTaskTransitionFailure>;

function transition(task: Task, action: string, from: readonly TaskStatus[], next: (task: Task) => Task): Transition {
  if (!from.includes(task.status)) {
    return Fail(new InvalidTaskTransitionFailure(task.id, task.status, action));
  }
  return Ok(next(task));
}

function withoutTransientState(task: Task): Task {
  const {
    pendingPermission: _permission,
    failure: _failure,
    interruptedAt: _interruptedAt,
    cancelledAt: _cancelledAt,
    needsReply: _needsReply,
    prioritisedAt: _prioritisedAt,
    review: _review,
    doing: _doing,
    operation: _operation,
    compacting: _compacting,
    ...rest
  } = task;
  return rest;
}

/** A closed task repeats no more. */
function withoutRepeat(task: Task): Task {
  const { repeat: _repeat, ...rest } = task;
  return rest;
}

/** The user makes a queued task the next to start, ahead of every other floor's; the latest one made next goes first. */
export function prioritiseTask(task: Task, now: string): Transition {
  return transition(task, 'prioritise', ['queued'], (t) => ({ ...t, prioritisedAt: now, updatedAt: now }));
}

export function markStarting(task: Task, now: string): Transition {
  return transition(task, 'start', ['queued', 'idle', 'stopped', 'failed'], (t) => ({
    ...withoutTransientState(t),
    status: 'starting',
    updatedAt: now,
  }));
}

export function sessionOpened(task: Task, sessionId: string, controls: SessionControls, now: string): Transition {
  return transition(task, 'open session', ['starting'], (t) => ({ ...t, sessionId, controls, updatedAt: now }));
}

export function turnStarted(task: Task, now: string): Transition {
  return transition(task, 'start a turn', ['starting', 'idle'], (t) => ({
    ...withoutTransientState(t),
    status: 'working',
    turns: t.turns + 1,
    updatedAt: now,
  }));
}

/** The task waits on the user; asked while it starts, it goes on starting once answered. */
export function permissionRequested(task: Task, request: PermissionRequest, now: string): Transition {
  return transition(task, 'request permission', ['starting', 'working', 'waiting'], (t) => ({
    ...t,
    status: 'waiting',
    pendingPermission: t.status === 'starting' ? { ...request, beforeSession: true } : request,
    updatedAt: now,
  }));
}

export function permissionSettled(task: Task, now: string): Transition {
  return transition(task, 'settle permission', ['waiting'], (t) => ({
    ...withoutTransientState(t),
    status: t.pendingPermission?.beforeSession ? 'starting' : 'working',
    updatedAt: now,
  }));
}

/**
 * Between turns, the task goes to whoever takes the next step of its playbook: it waits for the first free person of the
 * step's type, who starts a session of their own in the same folder.
 */
export function handTaskOver(
  task: Task,
  agentType: { readonly id: string; readonly harnessId: string },
  now: string,
): Transition {
  return transition(task, 'hand over', ['idle'], (t) => {
    const {
      staffId: _staff,
      sessionId: _session,
      controls: _controls,
      usage: _usage,
      ...rest
    } = withoutTransientState(t);
    return { ...rest, agentTypeId: agentType.id, harnessId: agentType.harnessId, status: 'queued', updatedAt: now };
  });
}

export function turnEnded(task: Task, now: string): Transition {
  return transition(task, 'end a turn', ['working', 'waiting'], (t) => ({
    ...withoutTransientState(t),
    status: 'idle',
    ...(t.repeat ? { repeat: repeatAfterTurn(t.repeat, now, t.tokens ?? 0) } : {}),
    updatedAt: now,
  }));
}

export function taskStopped(task: Task, now: string): Transition {
  return transition(task, 'stop', ['queued', 'starting', 'working', 'waiting', 'idle'], (t) => ({
    ...withoutTransientState(t),
    status: 'stopped',
    queuedMessages: [],
    updatedAt: now,
  }));
}

/** The person cancelled the task: it stops, and says the person stopped it, not the office or its work. */
export function taskCancelled(task: Task, now: string): Transition {
  const [stopped, failure] = taskStopped(task, now);
  if (failure) return Fail(failure);
  return Ok({ ...stopped, cancelledAt: now });
}

export function taskFailed(task: Task, failure: TaskFailureInfo, now: string): Transition {
  return transition(task, 'fail', ['starting', 'working', 'waiting', 'idle'], (t) => ({
    ...withoutTransientState(t),
    status: 'failed',
    failure,
    queuedMessages: [],
    updatedAt: now,
  }));
}

/** The reply that ended an idle task's turn asks the user these questions; a task doing anything else keeps none. */
export function askForReply(task: Task, questions: readonly ReplyQuestion[], now: string): Task {
  if (task.status !== 'idle' || questions.length === 0) return task;
  return { ...task, needsReply: questions, updatedAt: now };
}

/** The task's worktree is ready: its sessions work there from now on. */
export function withWorktree(task: Task, worktree: Worktree, now: string): Task {
  return { ...task, worktree, updatedAt: now };
}

/** The task's copy is ready: its sessions work there from now on. */
export function withCopy(task: Task, copy: TaskCopy, now: string): Task {
  return { ...task, copy, updatedAt: now };
}

/** The folder a task works in apart from the floor's (its worktree or its copy); undefined when it works in the floor's. */
export function ownFolder(task: Pick<Task, 'worktree' | 'copy'> | undefined): string | undefined {
  return task?.worktree?.path ?? task?.copy?.path;
}

export function closeTask(task: Task, now: string): Transition {
  return transition(task, 'close', ['queued', 'idle', 'stopped', 'failed'], (t) => ({
    ...withoutRepeat(withoutTransientState(t)),
    status: 'closed',
    queuedMessages: [],
    closedAt: now,
    updatedAt: now,
  }));
}

/** Closes an open task whatever it is doing, as firing its person does. */
export function abandonTask(task: Task, now: string): Task {
  return {
    ...withoutRepeat(withoutTransientState(task)),
    status: 'closed',
    queuedMessages: [],
    closedAt: now,
    updatedAt: now,
  };
}

/** The user stepped in; a step taken on a packet, or a send-back, also sends the work back from review. */
export function touched(task: Task, sentBack: boolean): Task {
  const back = sentBack || task.review !== undefined;
  return {
    ...task,
    touches: (task.touches ?? 0) + 1,
    ...(back ? { reviewRounds: (task.reviewRounds ?? 0) + 1 } : {}),
  };
}

export function queueMessage(task: Task, text: string, now: string): Result<Task, InvalidTaskFailure> {
  const message = text.trim();
  if (message.length === 0) {
    return Fail(new InvalidTaskFailure('A message needs some text.'));
  }
  return Ok({ ...task, queuedMessages: [...task.queuedMessages, message], updatedAt: now });
}

export function takeQueuedMessages(task: Task): { task: Task; messages: readonly string[] } {
  return { task: { ...task, queuedMessages: [] }, messages: task.queuedMessages };
}

/** A run mode picked for the task: its preset replaces any levels of its own. */
export function changeRunMode(task: Task, runMode: RunMode, now: string): Task {
  const { levels: _levels, planFirst: _planFirst, ...rest } = task;
  return { ...rest, runMode, updatedAt: now };
}

export function applyTaskActivity(task: Task, activity: AgentActivity, now: string): Task {
  switch (activity.type) {
    case 'plan':
      return { ...task, plan: activity.items, updatedAt: now };
    case 'usage':
      return { ...task, usage: activity.usage, updatedAt: now };
    case 'controls':
      return { ...task, controls: mergeControls(task.controls, activity.controls), updatedAt: now };
    case 'title':
      return activity.title.trim() ? { ...task, title: titleFrom(activity.title), updatedAt: now } : task;
    case 'compacting':
      return withCompacting(task, activity.active, now);
    case 'compaction':
      return { ...task, compactions: keepCompaction(task.compactions, activity.record), updatedAt: now };
    default:
      return task;
  }
}

function withCompacting(task: Task, active: boolean, now: string): Task {
  const { compacting: _compacting, ...rest } = task;
  return active ? { ...rest, compacting: true, updatedAt: now } : { ...rest, updatedAt: now };
}

/** Its session starts over without its conversation: the context it reported is gone, its compactions stay. */
export function contextStartedOver(task: Task): Task {
  const { usage: _usage, ...rest } = task;
  return rest;
}

/** The longest operation a task keeps, as a bubble shows it. */
const OPERATION_CHARS = 80;

/** The operation the person is on now, while the task works, named by the harness's latest tool call. */
export function nowOperating(task: Task, title: string | undefined): Task {
  const operation = title?.trim().slice(0, OPERATION_CHARS);
  if (!operation || task.status !== 'working' || task.operation === operation) return task;
  return { ...task, operation };
}

/** What the person is doing now, while the task works; the rest of the task stays as it was. */
export function nowDoing(task: Task, doing: TaskDoing | undefined): Task {
  if (!doing || task.status !== 'working' || task.doing === doing) return task;
  return { ...task, doing };
}

export function controlsOf(task: Task): SessionControls {
  return mergeControls(task.controls, {});
}

/** An update that brings efforts replaces the current effort too: a new model has levels of its own, or none. */
function mergeControls(current: SessionControls | undefined, update: Partial<SessionControls>): SessionControls {
  const controls: SessionControls = { modes: [], models: [], ...current };
  if (!update.efforts) return { ...controls, ...update };
  const { efforts: _efforts, currentEffortId: _effort, ...rest } = controls;
  return { ...rest, ...update };
}
