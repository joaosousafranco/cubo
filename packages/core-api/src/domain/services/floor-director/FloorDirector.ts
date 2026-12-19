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
import type { StaffMember } from '../../models/StaffMember';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import type { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLead, type HireLeadFailure, type Seated } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import {
  type CreateTaskFailure,
  type MessageFailure,
  TasksService,
} from '../tasks-service/TasksService';

/** How often the office looks for blocked leads on the floors with a director. */
export const WATCH_TICK_MS = 60 * 1000;

/** The title of the director's desk: the task they watch over the floor from and talk to the user in. */
export const DESK_TITLE = 'Watch over the floor';

/** One of the floor's lead tasks, as the director sees it. */
export type LeadView = {
  readonly task: Task;
  readonly person: string;
  readonly parts: readonly Task[];
  readonly blocked?: BlockedReason;
};

/** The floor the director watches over and its leads. */
export type LeadsView = {
  readonly floorName: string;
  readonly director: string;
  readonly leads: readonly LeadView[];
};

type Director = { readonly seated: Seated; readonly task: Task };

/**
 * The floor director at work: the office watches the floor's leads and tells the director about each one that looks
 * blocked, once; the director looks at the leads, messages them and restarts their tasks.
 */
@Injectable()
export class FloorDirector {
  private watching = false;

  constructor(
    private readonly lead: FloorLead,
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly clock: Clock,
    private readonly leadWatch: LeadWatch,
    private readonly taskLifecycle: TaskLifecycle,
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
   * messages reach them. It opens when the floor has a director and none is open; none without a director.
   */
  async desk(floorId: string): Promise<Result<Task | undefined, CreateTaskFailure>> {
    const seated = await this.lead.director(floorId);
    if (!seated) return Ok(undefined);
    const open = this.tasks.openDesk(seated.lead);
    if (open) return Ok(open);
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: DESK_TITLE,
      target: { kind: 'person', staffId: seated.lead.id },
      desk: true,
    });
    return failure ? Fail(failure) : Ok(started.task);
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

  /** The floor's open lead tasks, for the director who calls from one of their tasks. */
  async leads(callerTaskId: string): Promise<Result<LeadsView, NotFloorDirectorFailure>> {
    const [director, failure] = await this.directorOf(callerTaskId);
    if (failure) return Fail(failure);
    const { floor, lead } = director.seated;
    const [staff] = await this.staff.list();
    const all = this.journal.all();
    const blocked = this.leadWatch.blockedLeads(all, {
      floorId: floor.id,
      directorId: lead.id,
      now: this.clock.now(),
    });
    const leads = all
      .filter((task) => this.isLeadTask(task, director.seated))
      .map((task): LeadView => {
        const reason = blocked.find((each) => each.taskId === task.id)?.reason;
        return {
          task,
          person: staff?.find((s) => s.id === task.staffId)?.name ?? task.agentTypeId,
          parts: all.filter(
            (part) => part.parentTaskId === task.id && this.taskLifecycle.isOpen(part),
          ),
          ...(reason ? { blocked: reason } : {}),
        };
      });
    return Ok({ floorName: floor.name, director: lead.name, leads });
  }

  /** The director's message for a lead: it goes now when they are free, and waits in the queue while they work. */
  async message(
    callerTaskId: string,
    taskId: string,
    text: string,
  ): Promise<Result<Task, NotFloorDirectorFailure | NotALeadTaskFailure | MessageFailure>> {
    const [target, failure] = await this.leadTask(callerTaskId, taskId);
    if (failure) return Fail(failure);
    const { seated, task } = target;
    const [, sendFailure] = await this.tasks.send(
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
    const [, restartFailure] = await this.tasks.restart(task.id);
    if (restartFailure) return Fail(restartFailure);
    this.lead.note(seated.floor.id, seated.lead, { kind: 'restarted', ...this.about(task) });
    return Ok(task);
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
  }

  /** Tells the director at their desk. */
  private async tell(seated: Seated, message: string): Promise<boolean> {
    const [desk] = await this.desk(seated.floor.id);
    if (!desk) return false;
    const [, failure] = await this.tasks.send(desk.id, message);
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
      'Look with leads_list, help with leads_message or leads_restart, or ask the user.'
    );
  }
}
