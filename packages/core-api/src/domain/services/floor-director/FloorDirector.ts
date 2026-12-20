import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  BLOCKED_REASONS,
  type BlockedLead,
  type BlockedReason,
  LeadWatch,
} from '../../models/LeadWatch';
import { NotALeadTaskFailure } from '../../models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../models/NotFloorDirectorFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeText } from '../../models/SpecChangeText';
import type { StaffMember } from '../../models/StaffMember';
import { DESK_TITLE, type Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CARD_FILES_MAX, type TaskCard, TaskCards } from '../../models/TaskCard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import type { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type Overlap, TaskOverlaps } from '../../models/TaskOverlaps';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLead, type HireLeadFailure, type Seated } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCardBoard } from '../task-card-board/TaskCardBoard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import {
  type CreateTaskFailure,
  type MessageFailure,
  TasksService,
} from '../tasks-service/TasksService';

/** How often the office looks for blocked leads on the floors with a director. */
export const WATCH_TICK_MS = 60 * 1000;

/** One open task of the floor, as the director sees it: its card, why it looks blocked, the questions waiting on the user. */
export type FloorTaskView = {
  readonly card: TaskCard;
  readonly blocked?: BlockedReason;
  readonly waiting: number;
};

/** The floor the director watches over and its open tasks. */
export type FloorTasksView = {
  readonly floorName: string;
  readonly director: string;
  readonly tasks: readonly FloorTaskView[];
};

type Director = { readonly seated: Seated; readonly task: Task };

/**
 * The floor director at work: the office watches the floor's leads and tells the director about each one that looks
 * blocked, once; the director looks at the floor's tasks, messages their people, restarts a lead's task and starts work
 * for the user.
 */
@Injectable()
export class FloorDirector {
  private watching = false;

  constructor(
    private readonly lead: FloorLead,
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => TasksService)) private readonly tasksService: TasksService,
    private readonly clock: Clock,
    private readonly leadWatch: LeadWatch,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly board: TaskCardBoard,
    private readonly taskCards: TaskCards,
    private readonly taskOverlaps: TaskOverlaps,
    private readonly spec: SpecService,
    private readonly specChanges: SpecChangeService,
    private readonly specChangeText: SpecChangeText,
  ) {}

  /** The user hires the floor's director, who gets their desk at once. */
  async hire(floorId: string): Promise<Result<StaffMember, HireLeadFailure>> {
    const [member, failure] = await this.lead.hire(floorId);
    if (failure) return Fail(failure);
    // A desk that could not open now opens on the watch's next round.
    await this.desk(floorId);
    return Ok(member);
  }

  /**
   * The director's desk: one task per floor, theirs for as long as they are hired, where the office's notices and the user's
   * messages reach them. It opens when the floor has a director and none is open, one at a time per floor; none without a
   * director.
   */
  async desk(floorId: string): Promise<Result<Task | undefined, CreateTaskFailure>> {
    const seated = await this.lead.director(floorId);
    if (!seated) return Ok(undefined);
    const [desk, failure] = await this.tasksService.deskOf(seated.lead, { prompt: DESK_TITLE });
    return failure ? Fail(failure) : Ok(desk.task);
  }

  /** Opens the desk of every floor's director who has none: a director seated before desks gets one at start. */
  async openDesks(): Promise<void> {
    const [floors] = await this.floors.list();
    for (const floor of floors ?? []) if (floor.lead) await this.desk(floor.id);
  }

  /** Tells each floor's director about the leads that look blocked and that they were not told about yet. */
  async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    try {
      await this.openDesks();
      const [floors] = await this.floors.list();
      for (const floor of floors ?? []) {
        const seated = floor.lead ? await this.lead.director(floor.id) : undefined;
        if (seated) await this.watchFloor(seated);
      }
    } finally {
      this.watching = false;
    }
  }

  /** The floor's open tasks as cards, for the director who calls from one of their tasks. */
  async tasks(callerTaskId: string): Promise<Result<FloorTasksView, NotFloorDirectorFailure>> {
    const [director, failure] = await this.directorOf(callerTaskId);
    if (failure) return Fail(failure);
    const { floor, lead } = director.seated;
    const blocked = this.leadWatch.blockedLeads(this.journal.all(), {
      floorId: floor.id,
      directorId: lead.id,
      now: this.clock.now(),
    });
    const cards = await this.board.cardsOf(floor.id);
    const tasks = cards.map((card): FloorTaskView => {
      const reason = blocked.find((each) => each.taskId === card.taskId)?.reason;
      return {
        card,
        waiting: this.waitingOn(this.journal.get(card.taskId)),
        ...(reason ? { blocked: reason } : {}),
      };
    });
    return Ok({ floorName: floor.name, director: lead.name, tasks });
  }

  /** The director's message for a task of the floor: it goes now when its person is free, and waits in the queue while they work. */
  async message(
    callerTaskId: string,
    taskId: string,
    text: string,
  ): Promise<Result<Task, NotFloorDirectorFailure | NotALeadTaskFailure | MessageFailure>> {
    const [director, failure] = await this.directorOf(callerTaskId);
    if (failure) return Fail(failure);
    const { seated } = director;
    const task = this.journal.get(taskId);
    if (!task || !this.isOpenTask(task, seated)) return Fail(new NotALeadTaskFailure(taskId));
    const [, sendFailure] = await this.tasksService.send(
      task.id,
      `[${seated.lead.name}, the floor director] ${text}`,
    );
    if (sendFailure) return Fail(sendFailure);
    this.lead.note(seated.floor.id, seated.lead, {
      kind: 'messaged',
      ...this.about(task),
      text: text.trim(),
    });
    return Ok(task);
  }

  /** Starts a task for the user from what they told the director: the office reads it and finds who takes it. */
  async startTask(
    callerTaskId: string,
    prompt: string,
  ): Promise<Result<Task, NotFloorDirectorFailure | CreateTaskFailure>> {
    const [director, failure] = await this.directorOf(callerTaskId);
    if (failure) return Fail(failure);
    const { floor, lead } = director.seated;
    const [started, createFailure] = await this.tasksService.create({
      floorId: floor.id,
      prompt,
      target: { kind: 'auto' },
      givenByDirector: { staffId: lead.id, name: lead.name },
    });
    if (createFailure) return Fail(createFailure);
    this.lead.note(floor.id, lead, {
      kind: 'started',
      ...this.about(started.task),
      text: prompt.trim(),
    });
    return Ok(started.task);
  }

  /** Restarts a lead's stopped or failed task where it left off. */
  async restart(
    callerTaskId: string,
    taskId: string,
  ): Promise<
    Result<
      Task,
      | NotFloorDirectorFailure
      | NotALeadTaskFailure
      | TaskNotFoundFailure
      | InvalidTaskTransitionFailure
    >
  > {
    const [target, failure] = await this.leadTask(callerTaskId, taskId);
    if (failure) return Fail(failure);
    const { seated, task } = target;
    const [, restartFailure] = await this.tasksService.restart(task.id);
    if (restartFailure) return Fail(restartFailure);
    this.lead.note(seated.floor.id, seated.lead, { kind: 'restarted', ...this.about(task) });
    return Ok(task);
  }

  /**
   * The director checks, once, a task's intended change as its lead recorded it at `updatedAt`, and tells the lead the
   * scenarios of the floor's spec it may contradict. An answer that comes after the change was replaced or went is
   * dropped: it was about a change the lead no longer intends.
   */
  async checkChange(taskId: string, updatedAt: string): Promise<void> {
    const change = this.specChanges.of(taskId);
    const task = this.journal.get(taskId);
    if (change?.updatedAt !== updatedAt || !task) return;
    const found = await this.lead.contradiction(task, change);
    if (found.length === 0 || this.specChanges.of(taskId)?.updatedAt !== updatedAt) return;
    const seated = await this.lead.director(task.floorId);
    if (!seated) return;
    const [, failure] = await this.tasksService.send(
      task.id,
      this.specChangeText.contradictionMessage(seated.lead.name, found),
    );
    if (failure) return;
    this.lead.note(seated.floor.id, seated.lead, {
      kind: 'contradiction',
      ...this.about(task),
      text: found.map((each) => each.scenario.id).join(', '),
    });
  }

  private async watchFloor(seated: Seated): Promise<void> {
    const { floor, lead } = seated;
    const all = this.journal.all();
    const told = new Set(
      this.lead
        .list()
        .filter((entry) => entry.kind === 'helped' && entry.floorId === floor.id)
        .map((entry) => `${entry.taskId} ${entry.text}`),
    );
    const blocked = this.leadWatch.blockedLeads(all, {
      floorId: floor.id,
      directorId: lead.id,
      now: this.clock.now(),
    });
    const [staff] = await this.staff.list();
    for (const each of blocked) {
      if (told.has(`${each.taskId} ${this.keyOf(each)}`)) continue;
      // Blocked tasks are in the journal: the watch just read them there.
      const task = all.find((t) => t.id === each.taskId)!;
      const person = staff?.find((s) => s.id === task.staffId)?.name ?? task.agentTypeId;
      const sent = await this.tell(seated, this.blockedMessage(person, task, each.reason));
      if (sent)
        this.lead.note(floor.id, lead, {
          kind: 'helped',
          ...this.about(task),
          text: this.keyOf(each),
        });
    }
    await this.watchOverlaps(seated);
  }

  /** Tells the desk about each pair of trees that work on the same files or requirements, once, until the overlap is over. */
  private async watchOverlaps(seated: Seated): Promise<void> {
    const { floor, lead } = seated;
    const overlaps = this.taskOverlaps.between(await this.board.cardsOf(floor.id));
    const live = new Set<string | undefined>(overlaps.map((overlap) => overlap.key));
    const told = new Set<string | undefined>();
    for (const entry of this.lead.list())
      if (entry.kind === 'conflict' && entry.floorId === floor.id) {
        // An entry kept before conflicts had a key of their own kept the key as its text.
        const key = entry.key ?? entry.text;
        if (live.has(key)) told.add(key);
        else this.lead.forget(entry.id);
      }
    for (const overlap of overlaps) {
      if (told.has(overlap.key)) continue;
      const sent = await this.tell(seated, this.overlapMessage(overlap, floor.id));
      if (sent)
        this.lead.note(floor.id, lead, {
          kind: 'conflict',
          taskId: overlap.a.taskId,
          taskTitle: overlap.a.title,
          text: overlap.b.title,
          key: overlap.key,
        });
    }
  }

  /**
   * What the office tells the director about two tasks that work on the same files or requirements: each requirement
   * with its title in the floor's spec, or its id alone when it is gone from it.
   */
  private overlapMessage(overlap: Overlap, floorId: string): string {
    const titles = new Map(
      this.spec
        .kept(floorId)
        .flatMap((capability) => capability.requirements)
        .map((requirement) => [requirement.id, requirement.title]),
    );
    const requirements = overlap.requirements.map((id) => {
      const title = titles.get(id);
      return title ? `${id} ${title}` : id;
    });
    return [
      '[Office] These tasks work on the same files or requirements:',
      this.taskCards.describe(overlap.a),
      this.taskCards.describe(overlap.b),
      ...(overlap.files.length > 0
        ? [`Shared files: ${overlap.files.slice(0, CARD_FILES_MAX).join(', ')}`]
        : []),
      ...(requirements.length > 0 ? [`Shared requirements: ${requirements.join(', ')}`] : []),
      'Look with floor_tasks and tell them how to share the work with floor_message, or ask the user.',
    ].join('\n\n');
  }

  /** Tells the director at their desk. */
  private async tell(seated: Seated, message: string): Promise<boolean> {
    const [desk] = await this.desk(seated.floor.id);
    if (!desk) return false;
    const [, failure] = await this.tasksService.send(desk.id, message);
    return !failure;
  }

  private async directorOf(
    callerTaskId: string,
  ): Promise<Result<Director, NotFloorDirectorFailure>> {
    const task = this.journal.get(callerTaskId);
    const seated = task ? await this.lead.director(task.floorId) : undefined;
    if (!task || !seated || seated.lead.id !== task.staffId)
      return Fail(new NotFloorDirectorFailure(callerTaskId));
    return Ok({ seated, task });
  }

  private async leadTask(
    callerTaskId: string,
    taskId: string,
  ): Promise<Result<Director, NotFloorDirectorFailure | NotALeadTaskFailure>> {
    const [director, failure] = await this.directorOf(callerTaskId);
    if (failure) return Fail(failure);
    const task = this.journal.get(taskId);
    if (!task || !this.isLeadTask(task, director.seated))
      return Fail(new NotALeadTaskFailure(taskId));
    return Ok({ seated: director.seated, task });
  }

  /** An open task of the floor, a sub-task or not, that is not the director's own: their desk or any older task of theirs. */
  private isOpenTask(task: Task, seated: Seated): boolean {
    return (
      task.floorId === seated.floor.id &&
      !task.desk &&
      task.staffId !== seated.lead.id &&
      this.taskLifecycle.isOpen(task)
    );
  }

  /** What the user has to answer on a task: its questions, and the permission or question the agent waits on. */
  private waitingOn(task: Task | undefined): number {
    return (task?.needsReply?.length ?? 0) + (task?.pendingPermission ? 1 : 0);
  }

  /** A lead task: an open top-level task of the floor that is not the director's own. */
  private isLeadTask(task: Task, seated: Seated): boolean {
    return (
      task.floorId === seated.floor.id &&
      !task.parentTaskId &&
      task.staffId !== seated.lead.id &&
      this.taskLifecycle.isOpen(task)
    );
  }

  /** What a blocked lead is told by, so the director hears of it once: why, and since when. */
  private keyOf(blocked: BlockedLead): string {
    return `${blocked.reason} ${blocked.since}`;
  }

  private about(task: Task) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      ...(task.staffId ? { staffId: task.staffId } : {}),
    };
  }

  /** What the office tells the director about a lead that looks blocked. */
  private blockedMessage(person: string, task: Task, reason: BlockedReason): string {
    const why =
      reason === 'failed' && task.failure
        ? `${BLOCKED_REASONS[reason]} (${task.failure.message})`
        : BLOCKED_REASONS[reason];
    return (
      `[Office] ${person}'s task "${task.title}" (${task.id}) looks blocked: ${why}. ` +
      'Look with floor_tasks, help with floor_message or leads_restart, or ask the user.'
    );
  }
}
