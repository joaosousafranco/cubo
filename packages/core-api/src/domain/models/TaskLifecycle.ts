import type {
  AgentActivity,
  SessionControls,
  TaskDoing,
} from '@cubo/contract/kernel/AgentActivity';
import type { AutonomyLevels } from '@cubo/contract/kernel/Autonomy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Compaction } from '@cubo/contract/kernel/Compaction';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidTaskFailure } from './InvalidTaskFailure';
import { InvalidTaskTransitionFailure } from './InvalidTaskTransitionFailure';
import { MessageAlreadySentFailure } from './MessageAlreadySentFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Naming } from './Naming';
import {
  MAX_TITLE_LENGTH,
  type PermissionRequest,
  type Task,
  type TaskFailureInfo,
  type TaskStatus,
} from './Task';
import type { TaskCopy } from './TaskCopy';
import type { TaskPlace } from './TaskPlace';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeatRounds } from './TaskRepeatRounds';
import type { ReplyQuestion } from './TurnReading';
import type { Worktree } from './Worktree';

const ACTIVE: readonly TaskStatus[] = ['starting', 'working', 'waiting'];

type Transition = Result<Task, InvalidTaskTransitionFailure>;

const OPERATION_CHARS = 80;

/** A task's life: making, assigning and naming it, its turns, permissions, messages and close. */
@Injectable()
export class TaskLifecycle {
  constructor(
    private readonly naming: Naming,
    private readonly taskRepeatRounds: TaskRepeatRounds,
    private readonly compaction: Compaction,
  ) {}

  isActive(task: Task): boolean {
    return ACTIVE.includes(task.status);
  }

  isOpen(task: Pick<Task, 'status'>): boolean {
    return task.status !== 'closed';
  }

  canRestart(task: Task): boolean {
    return task.status === 'stopped' || task.status === 'failed';
  }

  titleFrom(prompt: string): string {
    const line = prompt.trim().split('\n', 1)[0]!.trim();
    return line.length <= MAX_TITLE_LENGTH
      ? line
      : `${line.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
  }

  createTask(input: {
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
    eventRound?: true;
    startedByApp?: string;
    givenByDirector?: { staffId: string; name: string };
    desk?: boolean;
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
      title: this.titleFrom(prompt),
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
      ...(input.eventRound ? { eventRound: true as const } : {}),
      ...(input.startedByApp ? { startedByApp: input.startedByApp } : {}),
      ...(input.givenByDirector ? { givenByDirector: input.givenByDirector } : {}),
      ...(input.desk ? { desk: true } : {}),
      ...(input.levels ? { levels: input.levels } : {}),
      ...(input.planFirst ? { planFirst: true } : {}),
      ...(input.finishOnItsOwn ? { finishOnItsOwn: true } : {}),
    });
  }

  /** Part of another task, given to a colleague. */
  isSubTask(task: Pick<Task, 'parentTaskId'>): boolean {
    return task.parentTaskId !== undefined;
  }

  /** A task waiting for the first free person of its type gets one. */
  assignTask(task: Task, staffId: string, now: string): Task {
    return { ...task, staffId, updatedAt: now };
  }

  /** The short name the office inferred from the prompt replaces the title taken from its first line. */
  giveName(task: Task, name: string, now: string): Result<Task, InvalidTaskFailure> {
    const title = this.naming.shortName(name);
    if (title.length === 0) {
      return Fail(new InvalidTaskFailure('A task name needs at least one word.'));
    }
    return Ok({ ...task, title, updatedAt: now });
  }

  private transition(
    task: Task,
    action: string,
    from: readonly TaskStatus[],
    next: (task: Task) => Task,
  ): Transition {
    if (!from.includes(task.status)) {
      return Fail(new InvalidTaskTransitionFailure(task.id, task.status, action));
    }
    return Ok(next(task));
  }

  private withoutTransientState(task: Task): Task {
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
      checkingRules: _checkingRules,
      turnInterrupted: _turnInterrupted,
      ...rest
    } = task;
    return rest;
  }

  /** A closed task repeats no more. */
  private withoutRepeat(task: Task): Task {
    const { repeat: _repeat, ...rest } = task;
    return rest;
  }

  /** The user makes a queued task the next to start, ahead of every other floor's; the latest one made next goes first. */
  prioritiseTask(task: Task, now: string): Transition {
    return this.transition(task, 'prioritise', ['queued'], (t) => ({
      ...t,
      prioritisedAt: now,
      updatedAt: now,
    }));
  }

  markStarting(task: Task, now: string): Transition {
    return this.transition(task, 'start', ['queued', 'idle', 'stopped', 'failed'], (t) => ({
      ...this.withoutTransientState(t),
      status: 'starting',
      updatedAt: now,
    }));
  }

  sessionOpened(
    task: Task,
    sessionId: string,
    controls: SessionControls,
    now: string,
    instructionsDigest: string,
  ): Transition {
    // A card asked while it opened stays on the task, which goes on opening under it.
    const from: TaskStatus = task.pendingPermission?.beforeSession ? 'waiting' : 'starting';
    return this.transition(task, 'open session', [from], (t) => ({
      ...t,
      sessionId,
      controls,
      instructionsDigest,
      updatedAt: now,
    }));
  }

  turnStarted(task: Task, now: string): Transition {
    return this.transition(task, 'start a turn', ['starting', 'idle'], (t) => ({
      ...this.withoutTransientState(t),
      status: 'working',
      turns: t.turns + 1,
      updatedAt: now,
    }));
  }

  /** The task waits on the user; asked while it starts, it goes on starting once answered. */
  permissionRequested(task: Task, request: PermissionRequest, now: string): Transition {
    return this.transition(task, 'request permission', ['starting', 'working', 'waiting'], (t) => ({
      ...t,
      status: 'waiting',
      pendingPermission: t.status === 'starting' ? { ...request, beforeSession: true } : request,
      updatedAt: now,
    }));
  }

  /** The task as it shows that the rule reviewer checks a request of it, or no longer does. */
  checkingRules(task: Task, checking: boolean, now: string): Task {
    const { checkingRules: _checking, ...rest } = task;
    return { ...rest, ...(checking ? { checkingRules: true as const } : {}), updatedAt: now };
  }

  /** The waiting request again, as it should now show: with another option recommended. */
  permissionRecommended(task: Task, request: PermissionRequest, now: string): Transition {
    return this.transition(task, 'recommend an option', ['waiting'], (t) => ({
      ...t,
      pendingPermission: request,
      updatedAt: now,
    }));
  }

  permissionSettled(task: Task, now: string): Transition {
    return this.transition(task, 'settle permission', ['waiting'], (t) => ({
      ...this.withoutTransientState(t),
      // Another request of the task may still be with the rule reviewer.
      ...(t.checkingRules ? { checkingRules: true as const } : {}),
      status: t.pendingPermission?.beforeSession ? 'starting' : 'working',
      updatedAt: now,
    }));
  }

  /**
   * Between turns, the task goes to whoever takes the next step of its playbook: it waits for the first free person of the
   * step's type, who starts a session of their own in the same folder.
   */
  handTaskOver(
    task: Task,
    agentType: { readonly id: string; readonly harnessId: string },
    now: string,
  ): Transition {
    return this.transition(task, 'hand over', ['idle'], (t) => {
      const {
        staffId: _staff,
        sessionId: _session,
        controls: _controls,
        usage: _usage,
        ...rest
      } = this.withoutTransientState(t);
      return {
        ...rest,
        agentTypeId: agentType.id,
        harnessId: agentType.harnessId,
        status: 'queued',
        updatedAt: now,
      };
    });
  }

  turnEnded(task: Task, now: string): Transition {
    return this.transition(task, 'end a turn', ['working', 'waiting'], (t) => ({
      ...this.withoutTransientState(t),
      status: 'idle',
      ...(t.repeat
        ? { repeat: this.taskRepeatRounds.repeatAfterTurn(t.repeat, now, t.tokens ?? 0) }
        : {}),
      updatedAt: now,
    }));
  }

  taskStopped(task: Task, now: string): Transition {
    return this.transition(
      task,
      'stop',
      ['queued', 'starting', 'working', 'waiting', 'idle'],
      (t) => ({
        ...this.withoutTransientState(t),
        status: 'stopped',
        queuedMessages: [],
        updatedAt: now,
      }),
    );
  }

  /** The person cancelled the task: it stops, and says the person stopped it, not the office or its work. */
  taskCancelled(task: Task, now: string): Transition {
    const [stopped, failure] = this.taskStopped(task, now);
    if (failure) return Fail(failure);
    return Ok({ ...stopped, cancelledAt: now });
  }

  taskFailed(task: Task, failure: TaskFailureInfo, now: string): Transition {
    return this.transition(task, 'fail', ['starting', 'working', 'waiting', 'idle'], (t) => ({
      ...this.withoutTransientState(t),
      status: 'failed',
      failure,
      queuedMessages: [],
      updatedAt: now,
    }));
  }

  /** The reply that ended an idle task's turn asks the user these questions; a task doing anything else keeps none. */
  askForReply(task: Task, questions: readonly ReplyQuestion[], now: string): Task {
    if (task.status !== 'idle' || questions.length === 0) return task;
    return { ...task, needsReply: questions, updatedAt: now };
  }

  /** The task's worktree is ready: its sessions work there from now on. */
  withWorktree(task: Task, worktree: Worktree, now: string): Task {
    return { ...task, worktree, updatedAt: now };
  }

  /** The task's copy is ready: its sessions work there from now on. */
  withCopy(task: Task, copy: TaskCopy, now: string): Task {
    return { ...task, copy, updatedAt: now };
  }

  /** The folder a task works in apart from the floor's (its worktree or its copy); undefined when it works in the floor's. */
  ownFolder(task: Pick<Task, 'worktree' | 'copy'> | undefined): string | undefined {
    return task?.worktree?.path ?? task?.copy?.path;
  }

  /**
   * The folder a task's sessions work in apart from the floor's: its own, or for a sub-task its parent task's; undefined
   * when it works in the floor's folder.
   */
  folderOf(
    task: Pick<Task, 'worktree' | 'copy' | 'parentTaskId'>,
    parent: Pick<Task, 'worktree' | 'copy'> | undefined,
  ): string | undefined {
    return this.ownFolder(task) ?? (task.parentTaskId ? this.ownFolder(parent) : undefined);
  }

  /** Where the task's own files are kept: the floor it belongs to and its id. */
  placeOf(task: Pick<Task, 'id' | 'floorId'>): TaskPlace {
    return { floorId: task.floorId, taskId: task.id };
  }

  closeTask(task: Task, now: string): Transition {
    return this.transition(task, 'close', ['queued', 'idle', 'stopped', 'failed'], (t) => ({
      ...this.withoutRepeat(this.withoutTransientState(t)),
      status: 'closed',
      queuedMessages: [],
      closedAt: now,
      updatedAt: now,
    }));
  }

  /** Closes an open task whatever it is doing, as firing its person does. */
  abandonTask(task: Task, now: string): Task {
    return {
      ...this.withoutRepeat(this.withoutTransientState(task)),
      status: 'closed',
      queuedMessages: [],
      closedAt: now,
      updatedAt: now,
    };
  }

  /** The user stepped in; a step taken on a packet, or a send-back, also sends the work back from review. */
  touched(task: Task, sentBack: boolean): Task {
    const back = sentBack || task.review !== undefined;
    return {
      ...task,
      touches: (task.touches ?? 0) + 1,
      ...(back ? { reviewRounds: (task.reviewRounds ?? 0) + 1 } : {}),
    };
  }

  queueMessage(task: Task, text: string, now: string): Result<Task, InvalidTaskFailure> {
    const message = text.trim();
    if (message.length === 0) {
      return Fail(new InvalidTaskFailure('A message needs some text.'));
    }
    return Ok({ ...task, queuedMessages: [...task.queuedMessages, message], updatedAt: now });
  }

  /** Takes back one queued message; it fails when that place no longer holds that text, as the queue was sent meanwhile. */
  unqueueMessage(
    task: Task,
    index: number,
    text: string,
    now: string,
  ): Result<Task, MessageAlreadySentFailure> {
    if (task.queuedMessages[index] !== text) {
      return Fail(new MessageAlreadySentFailure(task.id));
    }
    return Ok({
      ...task,
      queuedMessages: task.queuedMessages.filter((_, at) => at !== index),
      updatedAt: now,
    });
  }

  takeQueuedMessages(task: Task): { task: Task; messages: readonly string[] } {
    return { task: { ...task, queuedMessages: [] }, messages: task.queuedMessages };
  }

  /** A run mode picked for the task: its preset replaces any levels of its own. */
  changeRunMode(task: Task, runMode: RunMode, now: string): Task {
    const { levels: _levels, planFirst: _planFirst, ...rest } = task;
    return { ...rest, runMode, updatedAt: now };
  }

  applyTaskActivity(task: Task, activity: AgentActivity, now: string): Task {
    switch (activity.type) {
      case 'plan':
        return { ...task, plan: activity.items, updatedAt: now };
      case 'usage':
        return { ...task, usage: activity.usage, updatedAt: now };
      case 'controls':
        return {
          ...task,
          controls: this.mergeControls(task.controls, activity.controls),
          updatedAt: now,
        };
      case 'title':
        return activity.title.trim()
          ? { ...task, title: this.titleFrom(activity.title), updatedAt: now }
          : task;
      case 'compacting':
        return this.withCompacting(task, activity.active, now);
      case 'compaction':
        return {
          ...task,
          compactions: this.compaction.keepCompaction(task.compactions, activity.record),
          updatedAt: now,
        };
      default:
        return task;
    }
  }

  private withCompacting(task: Task, active: boolean, now: string): Task {
    const { compacting: _compacting, ...rest } = task;
    return active ? { ...rest, compacting: true, updatedAt: now } : { ...rest, updatedAt: now };
  }

  /** Its session starts over without its conversation: the context it reported is gone, its compactions stay. */
  contextStartedOver(task: Task): Task {
    const { usage: _usage, ...rest } = task;
    return rest;
  }

  /** The operation the person is on now, while the task works, named by the harness's latest tool call. */
  nowOperating(task: Task, title: string | undefined): Task {
    const operation = title?.trim().slice(0, OPERATION_CHARS);
    if (!operation || task.status !== 'working' || task.operation === operation) return task;
    return { ...task, operation };
  }

  /** What the person is doing now, while the task works; the rest of the task stays as it was. */
  nowDoing(task: Task, doing: TaskDoing | undefined): Task {
    if (!doing || task.status !== 'working' || task.doing === doing) return task;
    return { ...task, doing };
  }

  controlsOf(task: Task): SessionControls {
    return this.mergeControls(task.controls, {});
  }

  /** An update that brings efforts replaces the current effort too: a new model has levels of its own, or none. */
  private mergeControls(
    current: SessionControls | undefined,
    update: Partial<SessionControls>,
  ): SessionControls {
    const controls: SessionControls = { modes: [], models: [], ...current };
    if (!update.efforts) return { ...controls, ...update };
    const { efforts: _efforts, currentEffortId: _effort, ...rest } = controls;
    return { ...rest, ...update };
  }
}
