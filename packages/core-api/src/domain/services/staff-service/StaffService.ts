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
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorRules } from '../../models/FloorRules';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HireNames } from '../../models/HireNames';
import type { InvalidDepartmentNameFailure } from '../../models/InvalidDepartmentNameFailure';
import type { InvalidStaffFailure } from '../../models/InvalidStaffFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type DepartmentChoice, Staffing } from '../../models/Staffing';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffingPolicies } from '../../models/StaffingPolicies';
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
};

export type TaskHireFailure =
  HireFailure | InvalidDepartmentNameFailure | DepartmentNameTakenFailure;

/** Who the lounge firing let go, and who stayed because they got work or left the floor after the user looked. */
export type LoungeFiring = { readonly fired: readonly string[]; readonly kept: readonly string[] };

const HOUR_MS = 60 * 60 * 1000;

@Injectable()
export class StaffService {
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
    private readonly staffing: Staffing,
    private readonly staffingPolicies: StaffingPolicies,
    private readonly taskLifecycle: TaskLifecycle,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
  ) {}

  list(): Promise<Result<readonly StaffMember[], StorageFailure>> {
    return this.staff.list();
  }

  async hire(input: HireInput, autoHired = false): Promise<Result<StaffMember, HireFailure>> {
    return this.hired(input, autoHired, false);
  }

  /** Hires the floor's director: the only way to hire a person of the hidden director type. */
  async hireDirector(
    input: Omit<HireInput, 'agentTypeId'>,
  ): Promise<Result<StaffMember, HireFailure>> {
    return this.hired({ ...input, agentTypeId: FLOOR_DIRECTOR_TYPE_ID }, false, true);
  }

  private async hired(
    input: HireInput,
    autoHired: boolean,
    mayBeHidden: boolean,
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
    const [stored, storeFailure] = await this.store(member);
    if (storeFailure) return Fail(storeFailure);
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
    if (department.kind === 'existing') {
      return this.hire(
        { floorId, departmentId: department.department.id, agentTypeId, name },
        true,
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
    return this.hire({ floorId, departmentId, agentTypeId, name }, true);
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
    if (updated.departmentId !== member.departmentId) {
      const [, leftFailure] = await this.removeIfEmpty(member.floorId, member.departmentId);
      if (leftFailure) return Fail(leftFailure);
    }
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

  /** Lets a person go now, whatever they are doing: their open tasks close (a running turn is cancelled), then they leave. */
  async fire(staffId: string): Promise<Result<void, StaffNotFoundFailure | StorageFailure>> {
    const [member, getFailure] = await this.staff.get(staffId);
    if (getFailure) return Fail(getFailure);
    if (!member) return Fail(new StaffNotFoundFailure(staffId));
    return this.remove(member, {
      kind: 'released',
      name: member.name,
      agentTypeId: member.agentTypeId,
    });
  }

  /**
   * Fires the people of a floor's lounge the user chose, as the lounge showed them. Anyone who got work since, who helps on
   * a task still open, who is no longer on the floor, or who directs it, stays.
   */
  async fireLounge(
    floorId: string,
    staffIds: readonly string[],
  ): Promise<Result<LoungeFiring, StorageFailure>> {
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    const fired: string[] = [];
    const kept: string[] = [];
    for (const staffId of new Set(staffIds)) {
      const member = everyone.find((m) => m.id === staffId && m.floorId === floorId);
      if (
        !member ||
        floor?.lead?.staffId === staffId ||
        this.staffing.hasWork(staffId, this.journal.all()) ||
        this.staffing.helpsOnOpenTask(staffId, this.journal.all())
      ) {
        kept.push(staffId);
        continue;
      }
      const [, failure] = await this.remove(member, {
        kind: 'released',
        name: member.name,
        agentTypeId: member.agentTypeId,
      });
      if (failure) return Fail(failure);
      fired.push(staffId);
    }
    return Ok({ fired, kept });
  }

  /**
   * Lets go of the people who have been without work for longer than their floor allows. Runs every hour and when the office
   * starts. A stopped task still holds its person, and so does queued work on their floor that fits what they know.
   */
  async releaseIdle(): Promise<Result<readonly string[], StorageFailure>> {
    const [floors, floorsFailure] = await this.floors.list();
    if (floorsFailure) return Fail(floorsFailure);
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    const now = this.clock.now();
    const released: string[] = [];
    for (const member of everyone) {
      const floor = floors.find((f) => f.id === member.floorId);
      const since = this.staffing.withoutWorkSince(member, this.journal.all());
      // The floor's lead keeps the head desk without work.
      if (!floor || !since || floor.lead?.staffId === member.id) continue;
      const due = this.staffingPolicies.releaseDue(
        this.staffingPolicies.staffingPolicy(floor),
        since,
      );
      if (!due || due > now || this.fitsQueuedWork(member)) continue;
      const hours = Math.round((Date.parse(now) - Date.parse(since)) / HOUR_MS);
      const [, failure] = await this.remove(member, {
        kind: 'released',
        name: member.name,
        agentTypeId: member.agentTypeId,
        withoutWorkHours: hours,
      });
      if (failure) return Fail(failure);
      released.push(member.id);
    }
    return Ok(released);
  }

  /** Queued work on the person's floor, waiting for the first free person of their type. */
  private fitsQueuedWork(member: StaffMember): boolean {
    return this.journal
      .all()
      .some(
        (task) =>
          task.status === 'queued' &&
          !task.staffId &&
          task.floorId === member.floorId &&
          task.agentTypeId === member.agentTypeId,
      );
  }

  /**
   * The person leaves: a director leaves the head desk first, so nothing opens a desk for them meanwhile; their open tasks
   * close, they go, and so does their department when they were its last.
   */
  private async remove(
    member: StaffMember,
    notice: NoticeBody,
  ): Promise<Result<void, StorageFailure>> {
    const [, seatFailure] = await this.lead.leave(member);
    if (seatFailure) return Fail(seatFailure);
    const openTasks = this.journal
      .all()
      .filter((task) => task.staffId === member.id && this.taskLifecycle.isOpen(task));
    for (const task of openTasks) await this.runner.dismiss(task.id);
    const [, removeFailure] = await this.staff.remove(member.id);
    if (removeFailure) return Fail(removeFailure);
    const [, departmentFailure] = await this.removeIfEmpty(member.floorId, member.departmentId);
    if (departmentFailure) return Fail(departmentFailure);
    this.events.publish({ type: 'office.changed' });
    this.events.publish({ type: 'notice', notice });
    return Ok(undefined);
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

  /** A department goes away when its last person leaves it. */
  private async removeIfEmpty(
    floorId: string,
    departmentId: string,
  ): Promise<Result<void, StorageFailure>> {
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    if (everyone.some((m) => m.departmentId === departmentId)) return Ok(undefined);
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    const [without] = floor
      ? this.floorRules.removeDepartment(floor, departmentId, 0)
      : [undefined];
    if (!without) return Ok(undefined);
    const [, saveFailure] = await this.floors.save(without);
    if (saveFailure) return Fail(saveFailure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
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
