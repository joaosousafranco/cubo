import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DepartmentFit, type DepartmentFitChoice } from '../../models/DepartmentFit';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { NoAssigneeFailure } from '../../models/NoAssigneeFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from '../../models/OracleText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type AssignDecision,
  type QueueDecision,
  Staffing,
  type StaffingCheck,
  type StaffingDecision,
  type StaffingRequest,
} from '../../models/Staffing';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffingPolicies } from '../../models/StaffingPolicies';
import type { StaffMember } from '../../models/StaffMember';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskStartCancelledFailure } from '../../models/TaskStartCancelledFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HireNamer } from '../hire-namer/HireNamer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffReservations } from '../staff-reservations/StaffReservations';
import { StaffService, type TaskHireFailure } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskNotices } from '../task-notices/TaskNotices';

export type StaffingTarget =
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'agentType'; readonly agentTypeId: string };

/** How a task found its person: someone already here, a new hire, or nobody yet because it waits in the queue. */
export type Assignment =
  | { readonly kind: 'assigned'; readonly staff: StaffMember }
  | { readonly kind: 'hired'; readonly staff: StaffMember }
  | { readonly kind: 'queued'; readonly staff?: StaffMember };

/** The assignment and the agent type of whoever takes the task. */
export type Staffed = { readonly assignment: Assignment; readonly agentType: AgentType };

export type StaffingOptions = {
  /** The name a hire gets: the one the staffing check showed. */
  readonly hireName?: string;
  readonly signal?: AbortSignal;
  /** The task being staffed, when it is already saved: it does not count as work. */
  readonly taskId?: string;
};

export type StaffingResult<D extends StaffingDecision = StaffingDecision> = {
  readonly check: StaffingCheck<D>;
  readonly agentType: AgentType;
};

export type StaffingFailure =
  | FloorNotFoundFailure
  | StaffNotFoundFailure
  | AgentTypeNotFoundFailure
  | NoAssigneeFailure
  | StorageFailure;

/** How many times a type's task picks someone, when the one it picked left before it could hold them. */
const PICKS = 2;

type Inputs = {
  readonly floor: Floor;
  readonly people: readonly StaffMember[];
  readonly tasks: readonly Task[];
  readonly limit: number;
  readonly autoHire: boolean;
};

/** Finds who takes a task: the staffing check the New task dialog shows, and the same rules applied when a task starts. */
@Injectable()
export class TaskStaffing {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly journal: TaskJournal,
    private readonly settings: SettingsService,
    @Inject(forwardRef(() => StaffService)) private readonly staffService: StaffService,
    private readonly oracle: OfficeOracle,
    private readonly names: HireNamer,
    private readonly clock: Clock,
    private readonly events: OfficeEvents,
    private readonly notices: TaskNotices,
    private readonly staffing: Staffing,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly staffingPolicies: StaffingPolicies,
    private readonly departmentFit: DepartmentFit,
    private readonly oracleText: OracleText,
    private readonly reservations: StaffReservations,
  ) {}

  /** What staffing would do with a new task, without changing anything. */
  async check(
    floorId: string,
    target: StaffingTarget,
    options: StaffingOptions = {},
  ): Promise<Result<StaffingResult, StaffingFailure>> {
    const [inputs, failure] = await this.inputs(floorId, options.taskId);
    if (failure) return Fail(failure);
    if (target.kind === 'person') return this.checkPerson(inputs, target.staffId);
    const [agentType, typeFailure] = await this.agentType(target.agentTypeId, true);
    if (typeFailure) return Fail(typeFailure);
    const [check, checkFailure] = this.staffing.checkStaffing(
      await this.request(inputs, agentType, options.hireName),
    );
    return checkFailure ? Fail(checkFailure) : Ok({ check, agentType });
  }

  /**
   * Applies the staffing rules: a hire is made now, opening a department for the type when the floor has none that fits.
   * Whoever takes the task is reserved for it from the moment they are picked, so no sweep lets them go before the task is
   * in the journal: the caller saves the task, then calls `release`, also when the task is never saved.
   */
  async assign(
    floorId: string,
    target: StaffingTarget,
    options: StaffingOptions = {},
  ): Promise<Result<Staffed, StaffingFailure | TaskHireFailure | TaskStartCancelledFailure>> {
    let gone = target.kind === 'person' ? target.staffId : '';
    for (let pick = 0; pick < PICKS; pick += 1) {
      const [staffed, failure] = await this.pick(floorId, target, options);
      if (failure) return Fail(failure);
      const [left, leftFailure] = await this.leftSincePicked(staffed);
      if (leftFailure) return Fail(leftFailure);
      if (left === undefined) return Ok(staffed);
      gone = left;
      // A person named for the task is gone; a type's task picks once more, from the floor as it is now.
      if (target.kind === 'person') break;
    }
    return Fail(new StaffNotFoundFailure(gone));
  }

  /** Lets go of the person `assign` reserved for a task, once the task is in the journal or will never be. */
  release(staffed: Staffed): void {
    if (staffed.assignment.staff) this.reservations.release(staffed.assignment.staff.id);
  }

  private async pick(
    floorId: string,
    target: StaffingTarget,
    options: StaffingOptions,
  ): Promise<Result<Staffed, StaffingFailure | TaskHireFailure | TaskStartCancelledFailure>> {
    const [inputs, failure] = await this.inputs(floorId, options.taskId);
    if (failure) return Fail(failure);
    if (target.kind === 'person') {
      const [result, personFailure] = await this.checkPerson(inputs, target.staffId);
      if (personFailure) return Fail(personFailure);
      return Ok(
        this.reserved({
          assignment: this.settled(result.check.decision),
          agentType: result.agentType,
        }),
      );
    }
    const [agentType, typeFailure] = await this.agentType(target.agentTypeId, true);
    if (typeFailure) return Fail(typeFailure);
    const request = await this.request(inputs, agentType, options.hireName);
    const joinDepartmentId = await this.departmentThatFits(request, options.signal);
    if (options.signal?.aborted) return Fail(new TaskStartCancelledFailure(''));
    const [check, checkFailure] = this.staffing.checkStaffing({
      ...request,
      ...(joinDepartmentId ? { joinDepartmentId } : {}),
    });
    if (checkFailure) return Fail(checkFailure);
    const { decision } = check;
    if (decision.kind !== 'hire')
      return Ok(this.reserved({ assignment: this.settled(decision), agentType }));
    // The hire is reserved by the staff service before they are on the floor.
    const [hired, hireFailure] = await this.staffService.hireForTask({
      floorId,
      agentTypeId: agentType.id,
      name: decision.name,
      department: decision.department,
      reserve: true,
    });
    return hireFailure
      ? Fail(hireFailure)
      : Ok({ assignment: { kind: 'hired', staff: hired }, agentType });
  }

  /** The person picked, reserved for the task now. */
  private reserved(staffed: Staffed): Staffed {
    if (staffed.assignment.staff) this.reservations.reserve(staffed.assignment.staff.id);
    return staffed;
  }

  /**
   * The person was picked from the staff read before the awaits that came after, and reserved only then: one who was
   * leaving, or had already left, is let go of again, and their id told.
   */
  private async leftSincePicked(
    staffed: Staffed,
  ): Promise<Result<string | undefined, StorageFailure>> {
    const { staff: picked } = staffed.assignment;
    if (!picked) return Ok(undefined);
    const leaving = this.staffService.isLeaving(picked.id);
    const [current, failure] = await this.staff.get(picked.id);
    if (!failure && current && !leaving) return Ok(undefined);
    this.release(staffed);
    return failure ? Fail(failure) : Ok(picked.id);
  }

  /** A task that waited for the first free person of its type gets one, now that there is room to start it. */
  async staffWaiting(task: Task): Promise<boolean> {
    const [staffed] = await this.assign(
      task.floorId,
      { kind: 'agentType', agentTypeId: task.agentTypeId },
      { taskId: task.id },
    );
    if (!staffed) return false;
    const { assignment } = staffed;
    const current = this.journal.get(task.id);
    if (!assignment.staff || current?.status !== 'queued' || current.staffId) {
      this.release(staffed);
      return false;
    }
    const assigned = this.taskLifecycle.assignTask(current, assignment.staff.id, this.clock.now());
    this.journal.save(assigned);
    this.release(staffed);
    // Someone free taking a waiting task is no news; a hire for it is.
    if (assignment.kind === 'hired') {
      this.events.publish({
        type: 'notice',
        notice: this.notices.outcome(assigned, 'hired', assignment.staff.name),
      });
    }
    return true;
  }

  private async inputs(
    floorId: string,
    taskId: string | undefined,
  ): Promise<Result<Inputs, StaffingFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const { maxWorking, autoHire } = this.settings.current();
    return Ok({
      floor,
      people: everyone.filter((m) => m.floorId === floorId),
      tasks: this.journal.all().filter((t) => t.id !== taskId),
      limit: maxWorking,
      autoHire: this.staffingPolicies.autoHireOn(floor, autoHire),
    });
  }

  private async checkPerson(
    inputs: Inputs,
    staffId: string,
  ): Promise<Result<StaffingResult<AssignDecision | QueueDecision>, StaffingFailure>> {
    const person = inputs.people.find((m) => m.id === staffId);
    if (!person) return Fail(new StaffNotFoundFailure(staffId));
    const [agentType, typeFailure] = await this.agentType(person.agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    // Someone on their way out takes no new work, also when it is given to them by name.
    if (this.staffService.isLeaving(staffId)) return Fail(new StaffNotFoundFailure(staffId));
    return Ok({
      check: this.staffing.checkForPerson(person, inputs.tasks, inputs.limit),
      agentType,
    });
  }

  /** A type by its id; a hidden one is the office's own, so it is unknown to anyone choosing a type to staff. */
  private async agentType(
    agentTypeId: string,
    choosing = false,
  ): Promise<Result<AgentType, AgentTypeNotFoundFailure | StorageFailure>> {
    const [agentType, failure] = await this.agentTypes.get(agentTypeId);
    if (failure) return Fail(failure);
    return agentType && !(choosing && agentType.hidden)
      ? Ok(agentType)
      : Fail(new AgentTypeNotFoundFailure(agentTypeId));
  }

  private async request(
    inputs: Inputs,
    agentType: AgentType,
    hireName: string | undefined,
  ): Promise<StaffingRequest> {
    const name = hireName?.trim() || (await this.names.pick(inputs.people.map((m) => m.name)));
    // A one-task type was written to be hired: no auto-hire check, though the limit still holds.
    const autoHire = inputs.autoHire || agentType.temporary === true;
    return {
      ...inputs,
      autoHire,
      staff: inputs.people,
      agentType,
      hireName: name,
      isLeaving: (staffId) => this.staffService.isLeaving(staffId),
    };
  }

  /**
   * The existing department the office judges fits a type that would otherwise get a department of its own. Asked only when
   * a hire could happen and the floor has departments; no answer means a department of its own.
   */
  private async departmentThatFits(
    request: StaffingRequest,
    signal: AbortSignal | undefined,
  ): Promise<string | undefined> {
    const { floor, agentType, staff, autoHire } = request;
    if (
      !autoHire ||
      agentType.temporary ||
      floor.departments.length === 0 ||
      !this.staffing.needsDepartment(floor, agentType, staff)
    ) {
      return undefined;
    }
    const [types] = await this.agentTypes.list();
    const choices: DepartmentFitChoice[] = floor.departments.map((d) => {
      const typeIds = new Set(
        staff.filter((s) => s.departmentId === d.id).map((s) => s.agentTypeId),
      );
      const work = (types ?? [])
        .filter((t) => typeIds.has(t.id) && !t.hidden)
        .map((t) => t.description);
      return { id: d.id, name: d.name, work };
    });
    const [answer] = await this.oracle.ask({
      kind: 'department',
      floorId: floor.id,
      instruction: this.departmentFit.departmentFitInstruction(
        agentType,
        this.oracleText.typeName(agentType),
        choices,
      ),
      ...(signal ? { signal } : {}),
    });
    return answer === undefined
      ? undefined
      : this.departmentFit.parseDepartmentFit(answer, choices);
  }

  private settled(decision: AssignDecision | QueueDecision): Assignment {
    if (decision.kind === 'assign') return { kind: 'assigned', staff: decision.staff };
    return { kind: 'queued', ...(decision.staff ? { staff: decision.staff } : {}) };
  }
}
