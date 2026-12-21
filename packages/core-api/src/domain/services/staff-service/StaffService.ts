import type { NoticeBody } from '@cubo/contract/contract/Notices';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { FLOOR_DIRECTOR_TYPE_ID } from '../../models/BuiltInAgentTypes';
import type { DepartmentNameTakenFailure } from '../../models/DepartmentNameTakenFailure';
import { DepartmentNotFoundFailure } from '../../models/DepartmentNotFoundFailure';
import { DirectorStaysFailure } from '../../models/DirectorStaysFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorRules } from '../../models/FloorRules';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HireNames } from '../../models/HireNames';
import type { InvalidDepartmentNameFailure } from '../../models/InvalidDepartmentNameFailure';
import type { InvalidStaffFailure } from '../../models/InvalidStaffFailure';
import type { DepartmentChoice } from '../../models/Staffing';
import type { StaffChanges, StaffMember } from '../../models/StaffMember';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffMemberRules } from '../../models/StaffMemberRules';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HireNamer } from '../hire-namer/HireNamer';
import { PeopleLeaving } from '../people-leaving/PeopleLeaving';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffReservations } from '../staff-reservations/StaffReservations';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TaskRunner } from '../task-runner/TaskRunner';

export type HireInput = {
  readonly floorId: string;
  readonly departmentId: string;
  readonly agentTypeId: string;
  readonly name?: string;
  readonly modelId?: string;
  readonly effort?: string;
};

export type HireFailure =
  | FloorNotFoundFailure
  | DepartmentNotFoundFailure
  | AgentTypeNotFoundFailure
  | HiddenAgentTypeFailure
  | InvalidStaffFailure
  | StorageFailure;

export type TaskHire = {
  readonly floorId: string;
  readonly agentTypeId: string;
  readonly name: string;
  readonly department: DepartmentChoice;
  /** Keep the hire reserved for the task (StaffReservations) until the caller releases them, once the task is saved. */
  readonly reserve?: boolean;
};

export type TaskHireFailure =
  HireFailure | InvalidDepartmentNameFailure | DepartmentNameTakenFailure;

/** Whether nothing holds the person, asked against their floor as it is read right before they go. */
export type StillFree = (floor: Floor | undefined) => boolean;

/** How a person goes: fired, with the notice that says so, or leaving because nothing holds them, if that is still so. */
type Departure = { readonly notice: NoticeBody } | { readonly stillFree: StillFree };

@Injectable()
export class StaffService {
  /** The people being let go now: a firing and a sweep that meet let them go once. */
  private readonly leaving = new Set<string>();

  constructor(
    private readonly staff: StaffRepository,
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly names: HireNamer,
    private readonly clock: Clock,
    private readonly floorRules: FloorRules,
    private readonly staffMemberRules: StaffMemberRules,
    private readonly hireNames: HireNames,
    private readonly taskLifecycle: TaskLifecycle,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
    @Inject(forwardRef(() => PeopleLeaving)) private readonly peopleLeaving: PeopleLeaving,
    private readonly reservations: StaffReservations,
  ) {}

  list(): Promise<Result<readonly StaffMember[], StorageFailure>> {
    return this.staff.list();
  }

  async hire(input: HireInput, autoHired = false): Promise<Result<StaffMember, HireFailure>> {
    return this.hired(input, autoHired, false, false);
  }

  /** Hires the floor's director: the only way to hire a person of the hidden director type. */
  async hireDirector(
    input: Omit<HireInput, 'agentTypeId'>,
  ): Promise<Result<StaffMember, HireFailure>> {
    return this.hired({ ...input, agentTypeId: FLOOR_DIRECTOR_TYPE_ID }, false, true, false);
  }

  private async hired(
    input: HireInput,
    autoHired: boolean,
    mayBeHidden: boolean,
    reserve: boolean,
  ): Promise<Result<StaffMember, HireFailure>> {
    const [floor, floorFailure] = await this.floors.get(input.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(input.floorId));
    if (!this.floorRules.findDepartment(floor, input.departmentId))
      return Fail(new DepartmentNotFoundFailure(input.departmentId));
    const [agentType, typeFailure] = await this.agentTypes.get(input.agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    if (!agentType) return Fail(new AgentTypeNotFoundFailure(input.agentTypeId));
    if (agentType.hidden && !mayBeHidden) return Fail(new HiddenAgentTypeFailure(agentType.id));
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);

    const id = this.ids.newId('hire');
    const taken = everyone.filter((m) => m.floorId === floor.id).map((m) => m.name);
    const name = input.name ?? (await this.names.pick(taken));
    const [member, failure] = this.staffMemberRules.hireStaffMember({
      id,
      floorId: floor.id,
      departmentId: input.departmentId,
      agentTypeId: agentType.id,
      name,
      look: this.hireNames.lookForHire(name, id),
      now: this.clock.now(),
      autoHired,
      ...this.modelOf(input.modelId ?? agentType.model),
      ...this.effortOf(input.effort ?? agentType.effort),
    });
    if (failure) return Fail(failure);
    // Reserved before they are on the floor, so no sweep finds them there without the task they were hired for.
    if (reserve) this.reservations.reserve(id);
    const [stored, storeFailure] = await this.store(member);
    if (storeFailure) {
      if (reserve) this.reservations.release(id);
      return Fail(storeFailure);
    }
    await this.names.taken(stored.name);
    // A hire for a task is told with the task's outcome.
    if (!autoHired) {
      this.events.publish({
        type: 'notice',
        notice: {
          kind: 'hired',
          staffId: stored.id,
          name: stored.name,
          agentTypeId: stored.agentTypeId,
        },
      });
    }
    return Ok(stored);
  }

  /** The office hires someone for a task, opening the department made for the agent type when the floor has none. */
  async hireForTask(input: TaskHire): Promise<Result<StaffMember, TaskHireFailure>> {
    const { floorId, agentTypeId, name, department } = input;
    const reserve = input.reserve === true;
    if (department.kind === 'existing') {
      return this.hired(
        { floorId, departmentId: department.department.id, agentTypeId, name },
        true,
        false,
        reserve,
      );
    }
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const departmentId = this.ids.newId('department');
    const [withDepartment, departmentFailure] = this.floorRules.addDepartment(floor, {
      id: departmentId,
      name: department.name,
      defaultAgentTypeId: agentTypeId,
    });
    if (departmentFailure) return Fail(departmentFailure);
    const [, saveFailure] = await this.floors.save(withDepartment);
    if (saveFailure) return Fail(saveFailure);
    return this.hired({ floorId, departmentId, agentTypeId, name }, true, false, reserve);
  }

  async update(
    staffId: string,
    changes: StaffChanges,
  ): Promise<
    Result<
      StaffMember,
      | StaffNotFoundFailure
      | HiddenAgentTypeFailure
      | DirectorStaysFailure
      | InvalidStaffFailure
      | StorageFailure
    >
  > {
    const [member, getFailure] = await this.staff.get(staffId);
    if (getFailure) return Fail(getFailure);
    if (!member) return Fail(new StaffNotFoundFailure(staffId));
    const moves =
      (changes.departmentId !== undefined && changes.departmentId !== member.departmentId) ||
      (changes.agentTypeId !== undefined && changes.agentTypeId !== member.agentTypeId);
    if (moves) {
      // The floor director stays in their office, of their type, until they are fired.
      const [directs, floorFailure] = await this.directs(member.floorId, member.id);
      if (floorFailure) return Fail(floorFailure);
      if (directs) return Fail(new DirectorStaysFailure(member.id));
    }
    if (changes.agentTypeId && changes.agentTypeId !== member.agentTypeId) {
      const [next, typeFailure] = await this.agentTypes.get(changes.agentTypeId);
      if (typeFailure) return Fail(typeFailure);
      if (next?.hidden) return Fail(new HiddenAgentTypeFailure(next.id));
    }
    const [updated, failure] = this.staffMemberRules.updateStaffMember(member, changes);
    if (failure) return Fail(failure);
    const [stored, storeFailure] = await this.store(updated);
    if (storeFailure) return Fail(storeFailure);
    // Their sessions were opened as they were: the next turn opens one with the new type's instructions, model or effort.
    if (
      updated.agentTypeId !== member.agentTypeId ||
      updated.modelId !== member.modelId ||
      updated.effort !== member.effort
    ) {
      await this.runner.recycle(staffId);
    }
    return Ok(stored);
  }

  /**
   * Lets a person go now, whatever they are doing: their open tasks close (a running turn is cancelled), then they leave.
   * Once they have gone, the floor is swept, so helpers whom only their tasks held leave too. The firing is done when they
   * have gone: the sweep after it is best effort, and a sweep that fails leaves them for the next one.
   */
  async fire(staffId: string): Promise<Result<void, StaffNotFoundFailure | StorageFailure>> {
    const [member, getFailure] = await this.staff.get(staffId);
    if (getFailure) return Fail(getFailure);
    if (!member) return Fail(new StaffNotFoundFailure(staffId));
    const [, failure] = await this.remove(member, {
      notice: { kind: 'released', name: member.name, agentTypeId: member.agentTypeId },
    });
    if (failure) return Fail(failure);
    await this.peopleLeaving.sweep(member.floorId).catch(() => undefined);
    return Ok(undefined);
  }

  /**
   * The person leaves the floor because nothing holds them any more; whoever lets them go tells the user. `stillFree` asks
   * again, against the office and their floor as they are then, right before they go: work that reached them meanwhile, or
   * the head desk, keeps them, and no task of theirs is ever closed. Whether they left: not when they are already leaving,
   * already gone, or held again.
   */
  async leave(member: StaffMember, stillFree: StillFree): Promise<Result<boolean, StorageFailure>> {
    return this.remove(member, { stillFree });
  }

  /** Whether the person is on their way out, so no new work goes to them. */
  isLeaving(staffId: string): boolean {
    return this.leaving.has(staffId);
  }

  /**
   * The person leaves: a fired director leaves the head desk first, so nothing opens a desk for them meanwhile; a fired
   * person's open tasks close, and they go; their department stays on the floor, also when they were its last, so the next hire of
   * its type joins it again. Someone already leaving, or already gone, is left alone. Whether they left.
   */
  private async remove(
    member: StaffMember,
    departure: Departure,
  ): Promise<Result<boolean, StorageFailure>> {
    if (this.leaving.has(member.id)) return Ok(false);
    this.leaving.add(member.id);
    const removed = await this.removing(member, departure);
    this.leaving.delete(member.id);
    return removed;
  }

  private async removing(
    member: StaffMember,
    departure: Departure,
  ): Promise<Result<boolean, StorageFailure>> {
    const [current, getFailure] = await this.staff.get(member.id);
    if (getFailure) return Fail(getFailure);
    if (!current) return Ok(false);
    if ('notice' in departure) {
      const [, seatFailure] = await this.lead.leave(member);
      if (seatFailure) return Fail(seatFailure);
      const openTasks = this.journal
        .all()
        .filter((task) => task.staffId === member.id && this.taskLifecycle.isOpen(task));
      for (const task of openTasks) await this.runner.dismiss(task.id);
    } else {
      // Someone nothing holds never sits at the head desk, so it is never emptied for them: their floor is read again, and
      // a person made director since the sweep looked stays.
      const [floor, floorFailure] = await this.floors.get(member.floorId);
      if (floorFailure) return Fail(floorFailure);
      // Nothing is awaited between this check and the removal below, so no work can reach them in between unseen.
      if (!departure.stillFree(floor)) return Ok(false);
    }
    const [, removeFailure] = await this.staff.remove(member.id);
    if (removeFailure) return Fail(removeFailure);
    this.events.publish({ type: 'office.changed' });
    if ('notice' in departure) this.events.publish({ type: 'notice', notice: departure.notice });
    return Ok(true);
  }

  /** Whether the person sits at their floor's head desk. */
  private async directs(
    floorId: string,
    staffId: string,
  ): Promise<Result<boolean, StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return Ok(floor?.lead?.staffId === staffId);
  }

  private async store(member: StaffMember): Promise<Result<StaffMember, StorageFailure>> {
    const [, failure] = await this.staff.save(member);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(member);
  }

  private modelOf(modelId: string | undefined) {
    return modelId ? { modelId } : {};
  }

  private effortOf(effort: string | undefined) {
    return effort ? { effort } : {};
  }
}
