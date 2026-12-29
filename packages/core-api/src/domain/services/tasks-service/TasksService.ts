// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type Attachment, Attachments } from '@cubo/contract/kernel/Attachments';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Autonomy, type AutonomyLevels } from '@cubo/contract/kernel/Autonomy';
import { MAX_ATTEMPTS, type TaskRace } from '@cubo/contract/kernel/Rewind';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import type { AgentType } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { DeskTaskFailure } from '../../models/DeskTaskFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidTaskFailure } from '../../models/InvalidTaskFailure';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import type { MessageAlreadySentFailure } from '../../models/MessageAlreadySentFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Naming } from '../../models/Naming';
import type { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
import { AUTO_PLAYBOOK, type Playbook } from '../../models/Playbook';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Repeat } from '../../models/Repeat';
import type { StaffMember } from '../../models/StaffMember';
import type { StorageFailure } from '../../models/StorageFailure';
import { DESK_RUN_MODE, DESK_TITLE, type Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { TaskStartCancelledFailure } from '../../models/TaskStartCancelledFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Teamwork } from '../../models/Teamwork';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type TaskLead, type TaskTriage, Triage } from '../../models/Triage';
import { TriageFailure } from '../../models/TriageFailure';
import type { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AttachmentStore } from '../../ports/AttachmentStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';
import { PeopleLeaving } from '../people-leaving/PeopleLeaving';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../permission-desk/PermissionDesk';
import { PlaybookLibrary } from '../playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
import type { TaskHireFailure } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskNotices } from '../task-notices/TaskNotices';
import { TaskRunner } from '../task-runner/TaskRunner';
import {
  type Assignment,
  type Staffed,
  type StaffingFailure,
  type StaffingResult,
  type StaffingTarget,
  TaskStaffing,
} from '../task-staffing/TaskStaffing';
import { TaskTurns } from '../task-turns/TaskTurns';

export type TaskTarget =
  | { readonly kind: 'auto' }
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'agentType'; readonly agentTypeId: string };

export type NewTaskInput = {
  readonly floorId: string;
  readonly prompt: string;
  readonly target: TaskTarget;
  readonly runMode?: RunMode;
  /** The name a hire gets: the one the staffing check showed. */
  readonly hireName?: string;
  /** Lets the user cancel the task while the office is still starting it. */
  readonly startId?: string;
  /** Sent with the task's first message, however long it waits in the queue. */
  readonly attachments?: readonly Attachment[];
  /** False for a task another task started: the office picks its type but never splits it again. */
  readonly maySplit?: boolean;
  /** The task whose person started this one, when the office split the user's request. */
  readonly startedFrom?: string;
  /** Set when the task it came from is in a round that took in event content: it starts held to careful mode too. */
  readonly eventRound?: true;
  /** The app whose lead this task was handed to, when an app asked its lead. */
  readonly startedByApp?: string;
  /** The floor director who starts it for the user, from what the user told them. */
  readonly givenByDirector?: { readonly staffId: string; readonly name: string };
  /** The playbook it follows, or {@link AUTO_PLAYBOOK} for the office to choose one that fits, if any does. */
  readonly playbookId?: string;
  /** How many attempts race at the same work, each in its own worktree (or copy, on a floor without git); one when left out. */
  readonly attempts?: number;
  /** A session started outside the office in the floor's folder, which the task picks up there. */
  readonly resumeSessionId?: string;
  /** Whether the office accepts the work once it is done, without asking; left out, the office's setting. */
  readonly finishOnItsOwn?: boolean;
};

/** A task as the office starts it: the floor director's desk is opened only by {@link TasksService.deskOf}. */
type StartInput = NewTaskInput & { readonly desk?: true };

export type TaskOutcome = Assignment['kind'];

/** A started task, how it found its person and, unless it waits for the first free one, who that is. */
export type StartedTask = {
  readonly task: Task;
  readonly outcome: TaskOutcome;
  readonly staffName?: string;
};

/** The task started and, when the office read the request as unrelated pieces of work, the other leads' tasks. */
export type TaskStart = StartedTask & {
  readonly also: readonly StartedTask[];
  readonly notStarted: readonly { readonly name: string; readonly failure: CreateTaskFailure }[];
};

export type MessageFailure =
  TaskNotFoundFailure | InvalidTaskFailure | InvalidTaskTransitionFailure | StorageFailure;

export type CreateTaskFailure =
  | MessageFailure
  | FloorNotFoundFailure
  | StaffingFailure
  | TaskHireFailure
  | TriageFailure
  | TaskStartCancelledFailure
  | InvalidTaskFailure
  | PlaybookNotFoundFailure
  | StorageFailure;

type Plan = {
  readonly target: StaffingTarget;
  readonly prompt: string;
  /** The text the task's short name is inferred from, when the office has not named it yet. */
  readonly nameFrom: string;
  readonly name?: string;
  readonly leads: readonly TaskLead[];
  /** The playbook it follows: its first step's type takes it, and it is never split. */
  readonly playbook?: Playbook;
};

/** The director's desk, and how it started when it was opened just now. */
export type Desk = { readonly task: Task; readonly opened?: TaskStart };

/** What a desk opened now starts with. */
export type DeskOpening = { readonly prompt: string; readonly attachments?: readonly Attachment[] };

/** A start the user can cancel until it settles. */
type Start = { readonly signal: AbortSignal; readonly cancelled: TaskStartCancelledFailure };

type Found = Result<Task, TaskNotFoundFailure>;

/** The user's tasks: started, staffed, talked to, stopped and closed. */
@Injectable()
export class TasksService {
  private readonly starts = new Map<string, AbortController>();
  /** The desk opening now on each floor, so a second opener waits for it. */
  private readonly deskOpenings = new Map<string, Promise<unknown>>();

  constructor(
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
    private readonly permissions: PermissionDesk,
    @Inject(forwardRef(() => TaskStaffing)) private readonly staffing: TaskStaffing,
    private readonly oracle: OfficeOracle,
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly attachments: AttachmentStore,
    private readonly events: OfficeEvents,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
    @Inject(forwardRef(() => PlaybookLibrary)) private readonly playbooks: PlaybookLibrary,
    private readonly settings: SettingsService,
    private readonly notices: TaskNotices,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly triageText: Triage,
    private readonly playbookRules: PlaybookRules,
    private readonly teamwork: Teamwork,
    private readonly agentTypeRules: AgentTypeRules,
    private readonly naming: Naming,
    private readonly repeat: Repeat,
    private readonly attachmentRules: Attachments,
    private readonly autonomy: Autonomy,
    private readonly specChanges: SpecChangeService,
    @Inject(forwardRef(() => TaskTurns)) private readonly turns: TaskTurns,
    @Inject(forwardRef(() => PeopleLeaving)) private readonly leaving: PeopleLeaving,
  ) {}

  async recover(): Promise<Result<void, StorageFailure>> {
    const [tasks, failure] = await this.journal.load();
    if (failure) return Fail(failure);
    const interrupted = tasks.filter((task) => this.taskLifecycle.isActive(task));
    for (const task of interrupted) {
      await this.journal.transcript(task.id);
      this.journal.save({
        ...this.taskLifecycle.taskStopped(task, this.clock.now())[0]!,
        interruptedAt: this.clock.now(),
      });
      this.journal.record(task.id, {
        type: 'notice',
        severity: 'warning',
        text: 'office:interrupted',
      });
    }
    if (interrupted.length > 0) {
      this.events.publish({
        type: 'notice',
        notice: { kind: 'health', event: 'recovered', count: interrupted.length },
      });
    }
    this.runner.pump();
    // In the background, and never able to bring the office down: a failure is noted on its task.
    void this.endTurnsLeftOpen(tasks).catch(() => undefined);
    return Ok(undefined);
  }

  /**
   * The tasks of the user's own whose turn ended before the office went down, before their packet was made: each gets it
   * now, without holding up the office's start. One that follows a pull request, asks the user something, was rewound or
   * was interrupted waits for something else. A task whose packet fails gets a notice, and the others still get theirs.
   */
  private async endTurnsLeftOpen(tasks: readonly Task[]): Promise<void> {
    const open = tasks.filter(
      (task) =>
        task.status === 'idle' &&
        !this.taskLifecycle.isSubTask(task) &&
        !task.review &&
        !task.following &&
        !task.needsReply?.length &&
        !task.recap &&
        !task.turnInterrupted,
    );
    for (const task of open) {
      await this.turns.endedBeforeRestart(task).catch(() => {
        this.journal.record(task.id, {
          type: 'notice',
          severity: 'warning',
          text: 'office:packet-failed',
        });
      });
    }
  }

  list(): readonly Task[] {
    return this.journal.all();
  }

  async transcript(
    taskId: string,
  ): Promise<Result<readonly TranscriptEntry[], TaskNotFoundFailure | StorageFailure>> {
    const [, failure] = this.find(taskId);
    if (failure) return Fail(failure);
    return this.journal.transcript(taskId);
  }

  /** What staffing would do with a task given to a person or an agent type, for the New task dialog. */
  check(
    floorId: string,
    target: StaffingTarget,
    hireName?: string,
  ): Promise<Result<StaffingResult, StaffingFailure>> {
    return this.staffing.check(floorId, target, hireName ? { hireName } : {});
  }

  /**
   * Starts a task. Given neither a person nor an agent type, the office reads the prompt, picks the type that fits and names
   * the task; a request of unrelated pieces of work gets a task and a lead for each. Then staffing finds who takes it: someone
   * free, a new hire, or the queue.
   */
  async create(asked: NewTaskInput): Promise<Result<TaskStart, CreateTaskFailure>> {
    const [, attachmentsFailure] = this.checkAttachments(asked.attachments);
    if (attachmentsFailure) return Fail(attachmentsFailure);
    const startId = asked.startId ?? '';
    const cancel = new AbortController();
    if (startId) this.starts.set(startId, cancel);
    try {
      const seated =
        asked.target.kind === 'person' ? await this.lead.director(asked.floorId) : undefined;
      if (seated && asked.target.kind === 'person' && seated.lead.id === asked.target.staffId)
        return await this.toDesk(seated.lead, asked);
      return await this.start(asked, {
        signal: cancel.signal,
        cancelled: new TaskStartCancelledFailure(startId),
      });
    } finally {
      this.starts.delete(startId);
    }
  }

  /**
   * A task for the floor's director goes to their desk, their one conversation with the user, as a message: the desk opens
   * with it when none is open. Only the message and its attachments go: no playbook, race or run mode of a task.
   */
  private async toDesk(
    director: StaffMember,
    input: NewTaskInput,
  ): Promise<Result<TaskStart, CreateTaskFailure>> {
    const attachments = input.attachments ?? [];
    const [desk, failure] = await this.deskOf(director, { prompt: input.prompt, attachments });
    if (failure) return Fail(failure);
    if (desk.opened) return Ok(desk.opened);
    const [, sendFailure] = await this.send(desk.task.id, input.prompt, attachments);
    if (sendFailure) return Fail(sendFailure);
    return Ok({
      task: this.journal.get(desk.task.id)!,
      outcome: 'assigned',
      staffName: director.name,
      also: [],
      notStarted: [],
    });
  }

  /**
   * The director's desk: the one they have open, or one opened now with `opening`. The only place a desk opens, one at a
   * time per floor, so a floor never gets two.
   */
  async deskOf(
    director: StaffMember,
    opening: DeskOpening,
  ): Promise<Result<Desk, CreateTaskFailure>> {
    let pending = this.deskOpenings.get(director.floorId);
    while (pending) {
      await pending;
      pending = this.deskOpenings.get(director.floorId);
    }
    const open = this.openDesk(director) ?? this.adoptedDesk(director);
    if (open) return Ok({ task: open });
    const opened = this.start(
      {
        floorId: director.floorId,
        prompt: opening.prompt,
        target: { kind: 'person', staffId: director.id },
        desk: true,
        ...(opening.attachments?.length ? { attachments: opening.attachments } : {}),
      },
      { signal: new AbortController().signal, cancelled: new TaskStartCancelledFailure('') },
    );
    this.deskOpenings.set(director.floorId, opened);
    try {
      const [started, failure] = await opened;
      return failure ? Fail(failure) : Ok({ task: started.task, opened: started });
    } finally {
      this.deskOpenings.delete(director.floorId);
    }
  }

  /** The director's open desk on their floor, the newest when there are more. */
  private openDesk(director: Pick<StaffMember, 'id' | 'floorId'>): Task | undefined {
    return this.journal
      .all()
      .filter(
        (task) =>
          task.desk &&
          task.staffId === director.id &&
          task.floorId === director.floorId &&
          this.taskLifecycle.isOpen(task),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  }

  /**
   * The watch task of a director seated before desks, made their desk: their newest open top-level task that starts with
   * the desk's title. It is no packet to review any more; their other tasks stay as they are.
   */
  private adoptedDesk(director: Pick<StaffMember, 'id' | 'floorId'>): Task | undefined {
    const watch = this.journal
      .all()
      .filter(
        (task) =>
          task.staffId === director.id &&
          task.floorId === director.floorId &&
          !task.parentTaskId &&
          task.prompt.startsWith(DESK_TITLE) &&
          this.taskLifecycle.isOpen(task),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!watch) return undefined;
    const { review: _review, following: _following, ...rest } = watch;
    const desk: Task = { ...rest, desk: true, updatedAt: this.clock.now() };
    this.journal.save(desk);
    return desk;
  }

  /** A desk whose person still sits at their floor's head desk. */
  private async isGuardedDesk(task: Task): Promise<boolean> {
    if (!task.desk) return false;
    const seated = await this.lead.director(task.floorId);
    return seated !== undefined && seated.lead.id === task.staffId;
  }

  /** Cancels a task the office is still starting; false when it has started meanwhile (or never was). */
  cancelStart(startId: string): boolean {
    const start = this.starts.get(startId);
    start?.abort();
    return start !== undefined;
  }

  private async start(
    asked: StartInput,
    start: Start,
  ): Promise<Result<TaskStart, CreateTaskFailure>> {
    const [floor, floorFailure] = await this.floors.get(asked.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(asked.floorId));
    const attempts = Math.min(Math.max(asked.attempts ?? 1, 1), MAX_ATTEMPTS);
    // The attempts of a race each do the whole work: none is split.
    const input = attempts > 1 ? { ...asked, maySplit: false } : asked;
    const [plan, planFailure] = await this.plan(input, floor, start.signal);
    if (planFailure) return Fail(start.signal.aborted ? start.cancelled : planFailure);
    const race =
      attempts > 1 ? { id: this.ids.newId('task'), attempt: 1, of: attempts } : undefined;
    const [started, failure] = await this.startOne(floor.id, input, plan, start, race);
    if (failure) return Fail(start.signal.aborted ? start.cancelled : failure);
    if (input.target.kind === 'auto') await this.lead.gave(started.task, started.staffName);
    const also: StartedTask[] = [];
    const notStarted: { name: string; failure: CreateTaskFailure }[] = [];
    for (const lead of plan.leads.slice(1)) {
      const prompt = this.triageText.leadPrompt(input.prompt, lead, plan.leads);
      const piece = {
        target: { kind: 'agentType' as const, agentTypeId: lead.agentTypeId },
        prompt,
        nameFrom: lead.prompt,
        name: lead.name,
        leads: [],
      };
      const [other, otherFailure] = await this.startOne(
        floor.id,
        { ...input, hireName: undefined },
        piece,
        start,
      );
      if (otherFailure) notStarted.push({ name: lead.name, failure: otherFailure });
      else also.push(other);
    }
    for (let attempt = 2; race && attempt <= race.of; attempt++) {
      // Someone of the same type takes each other attempt: one person works on one task at a time.
      const target = { kind: 'agentType' as const, agentTypeId: started.task.agentTypeId };
      const [other, otherFailure] = await this.startOne(
        floor.id,
        { ...input, hireName: undefined },
        { ...plan, target },
        start,
        { ...race, attempt },
      );
      if (otherFailure) notStarted.push({ name: `#${attempt}`, failure: otherFailure });
      else also.push(other);
    }
    return Ok({ ...started, also, notStarted });
  }

  private async plan(
    input: NewTaskInput,
    floor: Floor,
    signal: AbortSignal,
  ): Promise<Result<Plan, CreateTaskFailure>> {
    const { target, prompt } = input;
    const [playbook, playbookFailure] = await this.playbookFor(input, floor, signal);
    if (playbookFailure) return Fail(playbookFailure);
    if (playbook) {
      return Ok({
        target: { kind: 'agentType', agentTypeId: this.playbookRules.firstType(playbook) },
        prompt,
        nameFrom: prompt,
        leads: [],
        playbook,
      });
    }
    if (target.kind !== 'auto') return Ok({ target, prompt, nameFrom: prompt, leads: [] });
    const [read, failure] = await this.triage(input.floorId, prompt, signal);
    if (failure) return Fail(failure);
    const maySplit = input.maySplit !== false;
    const leads = maySplit ? (read.leads ?? []) : [];
    const [first] = leads;
    if (!first) {
      // Separate tasks, one per item: who takes this one finds the items and starts a task for each.
      const each = maySplit ? read.each : undefined;
      return Ok({
        target: { kind: 'agentType', agentTypeId: read.agentTypeId },
        prompt: each ? this.teamwork.coordinatorPrompt(prompt, each) : prompt,
        nameFrom: prompt,
        name: read.name,
        leads: [],
      });
    }
    return Ok({
      target: { kind: 'agentType', agentTypeId: first.agentTypeId },
      prompt: this.triageText.leadPrompt(prompt, first, leads),
      nameFrom: first.prompt,
      name: first.name,
      leads,
    });
  }

  /** The playbook the user picked, or the one the office chose among those for the floor; none when nothing fits. */
  private async playbookFor(
    input: NewTaskInput,
    floor: Floor,
    signal: AbortSignal,
  ): Promise<Result<Playbook | undefined, PlaybookNotFoundFailure>> {
    const { playbookId } = input;
    if (!playbookId) return Ok(undefined);
    if (playbookId !== AUTO_PLAYBOOK) {
      const playbook = this.playbooks.get(playbookId);
      return playbook ? Ok(playbook) : Fail(new PlaybookNotFoundFailure(playbookId));
    }
    const fitting = this.playbooks
      .list()
      .filter((playbook) => this.playbookRules.fitsFloor(playbook, floor));
    if (fitting.length === 0) return Ok(undefined);
    const [answer] = await this.oracle.ask({
      kind: 'playbook',
      floorId: floor.id,
      instruction: this.playbookRules.playbookChoiceInstruction(input.prompt, fitting),
      signal,
    });
    const chosen = this.playbookRules.parsePlaybookChoice(
      answer ?? '',
      fitting.map((playbook) => playbook.id),
    );
    return Ok(fitting.find((playbook) => playbook.id === chosen));
  }

  private async triage(
    floorId: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<Result<TaskTriage, TriageFailure | StorageFailure>> {
    const [listed, failure] = await this.agentTypes.list();
    if (failure) return Fail(failure);
    // A one-task type is for its own task only; a hidden one belongs to the office.
    const types = listed.filter((type) => !type.temporary && !type.hidden && !type.proposal);
    if (types.length === 0) return Fail(new TriageFailure('the office has no agent types'));
    const [answer, oracleFailure] = await this.oracle.ask({
      kind: 'triage',
      floorId,
      instruction: `${await this.lead.triagePreface(floorId)}${this.triageText.triageInstruction(prompt, types, { shared: this.settings.current().teamwork !== 'alone' })}`,
      signal,
    });
    if (oracleFailure) return Fail(new TriageFailure(oracleFailure.message));
    const [read, parseFailure] = this.triageText.parseTriage(answer, types);
    return parseFailure ? Fail(new TriageFailure(parseFailure.message)) : Ok(read);
  }

  private async startOne(
    floorId: string,
    input: StartInput,
    plan: Plan,
    start: Start,
    race?: TaskRace,
  ): Promise<Result<StartedTask, CreateTaskFailure>> {
    const [staffed, staffingFailure] = await this.staffing.assign(floorId, plan.target, {
      ...(input.hireName ? { hireName: input.hireName } : {}),
      signal: start.signal,
    });
    if (staffingFailure) return Fail(staffingFailure);
    // The person stays reserved until the task is in the journal, or never will be: no sweep lets them go meanwhile.
    try {
      return await this.startStaffed(floorId, input, plan, start, staffed, race);
    } finally {
      this.staffing.release(staffed);
    }
  }

  private async startStaffed(
    floorId: string,
    input: StartInput,
    plan: Plan,
    start: Start,
    staffed: Staffed,
    race: TaskRace | undefined,
  ): Promise<Result<StartedTask, CreateTaskFailure>> {
    if (start.signal.aborted) return Fail(start.cancelled);
    const { assignment, agentType } = staffed;
    const now = this.clock.now();
    const [floor] = await this.floors.get(floorId);
    const [task, failure] = this.taskLifecycle.createTask({
      id: this.ids.newId('task'),
      floorId,
      ...(assignment.staff ? { staffId: assignment.staff.id } : {}),
      agentTypeId: agentType.id,
      harnessId: this.agentTypeRules.harnessIdOf(
        agentType,
        this.settings.current().officeHarnessId,
      ),
      prompt: plan.prompt,
      // The desk routes the work and never builds it: it never plans first, whatever the floor's dial.
      ...(input.desk
        ? { runMode: DESK_RUN_MODE }
        : this.autonomyFor(input.runMode, floor, agentType)),
      finishOnItsOwn: input.finishOnItsOwn ?? this.settings.current().finishOnItsOwn,
      now,
      ...(input.startedFrom ? { startedFrom: input.startedFrom } : {}),
      ...(input.eventRound ? { eventRound: true as const } : {}),
      ...(input.startedByApp ? { startedByApp: input.startedByApp } : {}),
      ...(input.givenByDirector ? { givenByDirector: input.givenByDirector } : {}),
      ...(input.desk ? { desk: true } : {}),
    });
    if (failure) return Fail(failure);
    const movedIn = input.resumeSessionId
      ? { ...task, sessionId: input.resumeSessionId, movedIn: true as const }
      : task;
    const raced = race ? { ...movedIn, race } : movedIn;
    const following = plan.playbook
      ? { ...raced, playbook: this.playbookRules.startPlaybook(plan.playbook) }
      : raced;
    const [named] = plan.name
      ? this.taskLifecycle.giveName(following, plan.name, now)
      : [undefined];
    const [, keepFailure] = await this.attachments.keep(
      this.taskLifecycle.placeOf(task),
      input.attachments ?? [],
    );
    if (keepFailure) return Fail(keepFailure);
    this.journal.save(named ?? following);
    this.runner.pump();
    if (!named) this.nameInBackground(task.id, task.floorId, plan.nameFrom);
    const started = this.journal.get(task.id)!;
    // Someone of the office taking the task, or it queueing, shows on the floor; only a hire is news.
    if (assignment.kind === 'hired') {
      this.events.publish({
        type: 'notice',
        notice: this.notices.outcome(started, 'hired', assignment.staff.name),
      });
    }
    return Ok({
      task: started,
      outcome: assignment.kind,
      ...(assignment.staff ? { staffName: assignment.staff.name } : {}),
    });
  }

  /** The short name, inferred from the prompt in the background, replaces the title taken from its first line. */
  private nameInBackground(taskId: string, floorId: string, text: string): void {
    void this.oracle
      .askInLine({ kind: 'name', floorId, instruction: this.naming.namingInstruction(text) })
      .then(([answer]) => {
        const task = this.journal.get(taskId);
        const [renamed] =
          task && answer !== undefined
            ? this.taskLifecycle.giveName(task, answer, this.clock.now())
            : [undefined];
        if (renamed) this.journal.save(renamed);
      });
  }

  /**
   * A message for the task's person: it goes now when they are free, and waits in the queue while they work, while a turn
   * or a start of the task is still under way, or while the office is at its limit of people working and they are not among
   * them.
   */
  async send(
    taskId: string,
    text: string,
    attachments: readonly Attachment[] = [],
  ): Promise<Result<void, MessageFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    const message = text.trim();
    if (!message) return Fail(new InvalidTaskFailure('A message needs some text.'));
    if (task.status === 'closed')
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'send'));
    const [, kept] = await this.keep(task, attachments);
    if (kept) return Fail(kept);
    // Read again: keeping the files gave way to others, such as a message sent at the same instant.
    const current = this.journal.get(taskId)!;
    if (current.status === 'closed')
      return Fail(new InvalidTaskTransitionFailure(taskId, current.status, 'send'));
    const free =
      !this.runner.isBusy(taskId) &&
      (current.status === 'idle' || this.taskLifecycle.canRestart(current)) &&
      this.runner.hasRoomFor(current);
    if (free && current.status === 'idle' && this.runner.hasSession(taskId)) {
      void this.runner.send(taskId, message);
    } else if (free) {
      void this.runner.start(taskId, { kind: 'message', text: message });
    } else {
      this.journal.save(this.taskLifecycle.queueMessage(current, message, this.clock.now())[0]!);
    }
    return Ok(undefined);
  }

  /** Takes back a message still waiting in the queue; it fails when it was sent meanwhile, so a cancel never races a send. */
  unqueue(
    taskId: string,
    index: number,
    text: string,
  ): Result<void, TaskNotFoundFailure | MessageAlreadySentFailure> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    const [kept, failure] = this.taskLifecycle.unqueueMessage(task, index, text, this.clock.now());
    if (failure) return Fail(failure);
    this.journal.save(kept);
    return Ok(undefined);
  }

  /** Answers what a task's person asked; a note with the answer reaches them as their next message. */
  answer(
    taskId: string,
    cardId: string,
    optionId: string,
    note?: string,
  ): Result<void, NoPendingPermissionFailure | UnknownPermissionOptionFailure> {
    const card = this.journal.get(taskId)?.pendingPermission;
    const asked = card?.titleCut ? `${card.title}…` : card?.title;
    const [, failure] = this.permissions.answer(taskId, cardId, optionId);
    if (failure) return Fail(failure);
    const words = note?.trim();
    if (words) void this.send(taskId, `[A note with my answer to “${asked}”] ${words}`);
    return Ok(undefined);
  }

  /** Cancels what the task's person is doing now; the task stays with them, ready for the next message. */
  async interrupt(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidTaskTransitionFailure>> {
    const [, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    return this.runner.interrupt(taskId);
  }

  /** Marks the conversation: the message that follows did not come from the paired console. */
  markNotFromConsole(taskId: string): void {
    this.journal.addEntry(taskId, { kind: 'unpaired' });
  }

  /** Adds a message to the work under way: it cuts the running turn short and goes at once. Otherwise it is a message. */
  async steer(
    taskId: string,
    text: string,
    attachments: readonly Attachment[] = [],
  ): Promise<Result<void, MessageFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    const message = text.trim();
    if (!message) return Fail(new InvalidTaskFailure('A message needs some text.'));
    // A card shown before the turn belongs to the start: there is no turn to cut short.
    const working =
      (task.status === 'working' || task.status === 'waiting') &&
      !task.pendingPermission?.beforeSession &&
      this.runner.hasSession(taskId);
    if (!working) return this.send(taskId, message, attachments);
    const [, kept] = await this.keep(task, attachments);
    if (kept) return Fail(kept);
    return this.runner.interrupt(taskId, message);
  }

  /** Keeps a message's attachments for the task's next turn, once they are within the limits. */
  private async keep(
    task: Task,
    attachments: readonly Attachment[],
  ): Promise<Result<void, InvalidTaskFailure | StorageFailure>> {
    const [, invalid] = this.checkAttachments(attachments);
    if (invalid) return Fail(invalid);
    return this.attachments.keep(this.taskLifecycle.placeOf(task), attachments);
  }

  /**
   * Stops the whole task: its sub-tasks stop too (one still waiting for room closes, and its person leaves when nothing
   * else holds them). A stopped task keeps its person. The sessions and the worktree stay, for a restart. The floor director's desk does not stop: it only restarts.
   */
  async stop(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidTaskTransitionFailure | DeskTaskFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    if (await this.isGuardedDesk(task)) return Fail(new DeskTaskFailure(taskId));
    const subTasks = this.subTasksOf(taskId);
    for (const subTask of subTasks) {
      if (subTask.status === 'queued') await this.runner.dismiss(subTask.id);
      else if (subTask.status !== 'stopped' && subTask.status !== 'failed')
        await this.runner.stop(subTask.id);
    }
    // A task waiting for its colleagues has nothing of its own to stop.
    if (!(subTasks.length > 0 && task.status === 'idle')) {
      const [, failure] = await this.runner.stop(taskId);
      if (failure) return Fail(failure);
    }
    // The user stopped the work, so a repeat waits for them to resume it rather than start again on its own.
    // Stopping keeps the task, so it is still in the journal.
    const stopped = this.journal.get(taskId)!;
    if (stopped.repeat && !stopped.repeat.paused)
      this.journal.save(this.repeat.pauseRepeat(stopped, true, this.clock.now())[0]!);
    await this.leaving.sweep(task.floorId);
    return Ok(undefined);
  }

  /** Makes a queued task the next to start, ahead of the queue of every floor. */
  async prioritise(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidTaskTransitionFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    const [prioritised, failure] = this.taskLifecycle.prioritiseTask(task, this.clock.now());
    if (failure) return Fail(failure);
    this.journal.save(prioritised);
    this.runner.pump();
    return Ok(undefined);
  }

  /**
   * Restarts a stopped task where it left off, with its stopped sub-tasks: each carries on without starting over, and the
   * task is told that its colleagues carry on too.
   */
  async restart(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidTaskTransitionFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    if (!this.taskLifecycle.canRestart(task))
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'restart'));
    const stopped = this.subTasksOf(taskId).filter((task) => this.taskLifecycle.canRestart(task));
    void this.runner.start(taskId, {
      kind: 'continue',
      ...(stopped.length > 0 ? { colleagues: true } : {}),
    });
    for (const subTask of stopped) void this.runner.start(subTask.id, { kind: 'continue' });
    return Ok(undefined);
  }

  /**
   * Closes the task and its open sub-tasks, whatever they are doing; their people leave the floor once nothing else holds
   * them. The floor director's desk
   * stays open until they are fired. Its intended change to the floor's spec is let go, unless a pull request of it is
   * followed: that change waits for the pull request to end.
   */
  async close(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidTaskTransitionFailure | DeskTaskFailure>> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    if (await this.isGuardedDesk(task)) return Fail(new DeskTaskFailure(taskId));
    const [, failure] = await this.runner.close(taskId);
    if (failure) return Fail(failure);
    if (!task.following) await this.specChanges.discard(taskId);
    for (const subTask of this.subTasksOf(taskId)) await this.runner.dismiss(subTask.id);
    await this.leaving.sweep(task.floorId);
    return Ok(undefined);
  }

  private subTasksOf(taskId: string): Task[] {
    return this.journal
      .all()
      .filter((task) => task.parentTaskId === taskId && this.taskLifecycle.isOpen(task));
  }

  /** The task's open sub-tasks and their own, however deep: the people working on it besides its lead. */
  private openDescendants(taskId: string): Task[] {
    return this.subTasksOf(taskId).flatMap((subTask) => [
      subTask,
      ...this.openDescendants(subTask.id),
    ]);
  }

  /**
   * Sets the run mode of the task and, with it, of all its agents — its open sub-tasks — so the whole team works the same
   * way from its next prompt. To change one agent alone, set the run mode of that sub-task.
   */
  async setRunMode(taskId: string, runMode: RunMode): Promise<Result<void, TaskNotFoundFailure>> {
    const [, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    await this.runner.setRunMode(taskId, runMode);
    for (const subTask of this.openDescendants(taskId))
      await this.runner.setRunMode(subTask.id, runMode);
    return Ok(undefined);
  }

  /** Whether the office accepts the task's work once it is done, from its next packet on. */
  setFinishOnItsOwn(taskId: string, on: boolean): Result<void, TaskNotFoundFailure> {
    const [task, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    const { finishOnItsOwn: _was, ...rest } = task;
    this.journal.save({
      ...rest,
      ...(on ? { finishOnItsOwn: true } : {}),
      updatedAt: this.clock.now(),
    });
    return Ok(undefined);
  }

  async setModel(taskId: string, modelId: string): Promise<Result<void, TaskNotFoundFailure>> {
    const [, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    await this.runner.setModel(taskId, modelId);
    return Ok(undefined);
  }

  async setEffort(taskId: string, effortId: string): Promise<Result<void, TaskNotFoundFailure>> {
    const [, notFound] = this.find(taskId);
    if (notFound) return Fail(notFound);
    await this.runner.setEffort(taskId, effortId);
    return Ok(undefined);
  }

  /**
   * Something the user does to a task: the task counts the touch first, so the turn it starts sees it, and a review round
   * when its work was a packet or is sent back. What did not go through is not counted.
   */
  async byYou<T, F extends Failure>(
    taskId: string,
    act: () => Promise<Result<T, F>>,
    sentBack = false,
  ): Promise<Result<T, F>> {
    const before = this.journal.get(taskId);
    if (before) this.journal.save(this.taskLifecycle.touched(before, sentBack));
    const result = await act();
    const current = this.journal.get(taskId);
    if (result[1] !== undefined && before && current) {
      const { touches: _touches, reviewRounds: _rounds, ...rest } = current;
      this.journal.save({
        ...rest,
        ...(before.touches === undefined ? {} : { touches: before.touches }),
        ...(before.reviewRounds === undefined ? {} : { reviewRounds: before.reviewRounds }),
      });
    }
    return result;
  }

  private find(taskId: string): Found {
    const task = this.journal.get(taskId);
    return task ? Ok(task) : Fail(new TaskNotFoundFailure(taskId));
  }

  private checkAttachments(
    attachments: readonly Attachment[] = [],
  ): Result<void, InvalidTaskFailure> {
    const problem = this.attachmentRules.attachmentProblem(attachments);
    return problem
      ? Fail(new InvalidTaskFailure(this.attachmentRules.describeAttachmentProblem(problem)))
      : Ok(undefined);
  }

  /**
   * How much a new task may do alone: the run mode picked for it; else the preset its type earned on the floor; else its
   * floor's dial, with the dial's own levels when they are custom; else its agent type's default run mode.
   */
  private autonomyFor(
    picked: RunMode | undefined,
    floor: Floor | undefined,
    agentType: AgentType,
  ): { runMode: RunMode; levels?: AutonomyLevels; planFirst?: boolean } {
    if (picked) return { runMode: picked };
    const earned = floor?.typeDials?.[agentType.id];
    if (earned) return { runMode: this.autonomy.runModeOfPreset(earned, false) };
    const dial = floor?.autonomy;
    if (!dial) return { runMode: agentType.defaultRunMode };
    return {
      runMode: this.autonomy.runModeOfPreset(dial.preset, false),
      ...(dial.preset === 'custom' ? { levels: dial.levels } : {}),
      ...(dial.planFirst ? { planFirst: true } : {}),
    };
  }
}
