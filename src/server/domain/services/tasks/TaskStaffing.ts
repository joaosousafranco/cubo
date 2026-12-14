import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { AgentType } from '../../models/agent-type/AgentType';
import { AgentTypeNotFoundFailure } from '../../models/agent-type/failures/AgentTypeNotFoundFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { autoHireOn } from '../../models/floor/StaffingPolicy';
import {
  type DepartmentFitChoice,
  departmentFitInstruction,
  parseDepartmentFit,
} from '../../models/oracle/DepartmentFit';
import { typeName } from '../../models/oracle/OracleText';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import {
  type AssignDecision,
  checkForPerson,
  checkStaffing,
  needsDepartment,
  type QueueDecision,
  type StaffingCheck,
  type StaffingDecision,
  type StaffingRequest,
} from '../../models/staff/Staffing';
import type { StaffMember } from '../../models/staff/StaffMember';
import type { NoAssigneeFailure } from '../../models/task/failures/NoAssigneeFailure';
import { TaskStartCancelledFailure } from '../../models/task/failures/TaskStartCancelledFailure';
import { assignTask, type Task } from '../../models/task/Task';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';
import type { OfficeOracle } from '../oracle/OfficeOracle';
import type { HireNamer } from '../staff/HireNamer';
import type { StaffService, TaskHireFailure } from '../staff/StaffService';
import type { TaskJournal } from './TaskJournal';
import { outcomeNotice } from './TaskNotices';
import type { SettingsProvider } from './TaskRunner';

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

type Inputs = {
  readonly floor: Floor;
  readonly people: readonly StaffMember[];
  readonly tasks: readonly Task[];
  readonly limit: number;
  readonly autoHire: boolean;
};

/** Finds who takes a task: the staffing check the New task dialog shows, and the same rules applied when a task starts. */
export class TaskStaffing {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly staff: Repository<StaffMember>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly journal: TaskJournal,
    private readonly settings: SettingsProvider,
    private readonly staffService: StaffService,
    private readonly oracle: OfficeOracle,
    private readonly names: HireNamer,
    private readonly clock: Clock,
    private readonly events: OfficeEvents,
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
    const [agentType, typeFailure] = await this.agentType(target.agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    const [check, checkFailure] = checkStaffing(await this.request(inputs, agentType, options.hireName));
    return checkFailure ? Fail(checkFailure) : Ok({ check, agentType });
  }

  /** Applies the staffing rules: a hire is made now, opening a department for the type when the floor has none that fits. */
  async assign(
    floorId: string,
    target: StaffingTarget,
    options: StaffingOptions = {},
  ): Promise<Result<Staffed, StaffingFailure | TaskHireFailure | TaskStartCancelledFailure>> {
    const [inputs, failure] = await this.inputs(floorId, options.taskId);
    if (failure) return Fail(failure);
    if (target.kind === 'person') {
      const [result, personFailure] = await this.checkPerson(inputs, target.staffId);
      if (personFailure) return Fail(personFailure);
      return Ok({ assignment: settled(result.check.decision), agentType: result.agentType });
    }
    const [agentType, typeFailure] = await this.agentType(target.agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    const request = await this.request(inputs, agentType, options.hireName);
    const joinDepartmentId = await this.departmentThatFits(request, options.signal);
    if (options.signal?.aborted) return Fail(new TaskStartCancelledFailure(''));
    const [check, checkFailure] = checkStaffing({ ...request, ...(joinDepartmentId ? { joinDepartmentId } : {}) });
    if (checkFailure) return Fail(checkFailure);
    const { decision } = check;
    if (decision.kind !== 'hire') return Ok({ assignment: settled(decision), agentType });
    const [hired, hireFailure] = await this.staffService.hireForTask({
      floorId,
      agentTypeId: agentType.id,
      name: decision.name,
      department: decision.department,
    });
    return hireFailure ? Fail(hireFailure) : Ok({ assignment: { kind: 'hired', staff: hired }, agentType });
  }

  /** A task that waited for the first free person of its type gets one, now that there is room to start it. */
  async staffWaiting(task: Task): Promise<boolean> {
    const [staffed] = await this.assign(
      task.floorId,
      { kind: 'agentType', agentTypeId: task.agentTypeId },
      { taskId: task.id },
    );
    const assignment = staffed?.assignment;
    const current = this.journal.get(task.id);
    if (!assignment?.staff || current?.status !== 'queued' || current.staffId) return false;
    const assigned = assignTask(current, assignment.staff.id, this.clock.now());
    this.journal.save(assigned);
    // Someone free taking a waiting task is no news; a hire for it is.
    if (assignment.kind === 'hired') {
      this.events.publish({ type: 'notice', notice: outcomeNotice(assigned, 'hired', assignment.staff.name) });
    }
    return true;
  }

  private async inputs(floorId: string, taskId: string | undefined): Promise<Result<Inputs, StaffingFailure>> {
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
      autoHire: autoHireOn(floor, autoHire),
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
    return Ok({ check: checkForPerson(person, inputs.tasks, inputs.limit), agentType });
  }

  private async agentType(agentTypeId: string): Promise<Result<AgentType, AgentTypeNotFoundFailure | StorageFailure>> {
    const [agentType, failure] = await this.agentTypes.get(agentTypeId);
    if (failure) return Fail(failure);
    return agentType ? Ok(agentType) : Fail(new AgentTypeNotFoundFailure(agentTypeId));
  }

  private async request(inputs: Inputs, agentType: AgentType, hireName: string | undefined): Promise<StaffingRequest> {
    const name = hireName?.trim() || (await this.names.pick(inputs.people.map((m) => m.name)));
    // A one-task type was written to be hired: no auto-hire check, though the limit still holds.
    const autoHire = inputs.autoHire || agentType.temporary === true;
    return { ...inputs, autoHire, staff: inputs.people, agentType, hireName: name };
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
      !needsDepartment(floor, agentType, staff)
    ) {
      return undefined;
    }
    const [types] = await this.agentTypes.list();
    const choices: DepartmentFitChoice[] = floor.departments.map((d) => {
      const typeIds = new Set(staff.filter((s) => s.departmentId === d.id).map((s) => s.agentTypeId));
      const work = (types ?? []).filter((t) => typeIds.has(t.id)).map((t) => t.description);
      return { id: d.id, name: d.name, work };
    });
    const [answer] = await this.oracle.ask({
      kind: 'department',
      instruction: departmentFitInstruction(agentType, typeName(agentType), choices),
      ...(signal ? { signal } : {}),
    });
    return answer === undefined ? undefined : parseDepartmentFit(answer, choices);
  }
}

function settled(decision: AssignDecision | QueueDecision): Assignment {
  if (decision.kind === 'assign') return { kind: 'assigned', staff: decision.staff };
  return { kind: 'queued', ...(decision.staff ? { staff: decision.staff } : {}) };
}
