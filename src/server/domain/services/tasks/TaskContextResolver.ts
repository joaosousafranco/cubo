import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../../models/agent-type/AgentType';
import { AgentTypeNotFoundFailure } from '../../models/agent-type/failures/AgentTypeNotFoundFailure';
import { type Department, type Floor, findDepartment } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/harness/failures/HarnessNotFoundFailure';
import type { Harness } from '../../models/harness/Harness';
import { skillOnFloor } from '../../models/library/FloorLibrary';
import type { Skill } from '../../models/library/Skill';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import type { StaffMember } from '../../models/staff/StaffMember';
import type { Task } from '../../models/task/Task';
import type { Repository } from '../../ports/Repository';

export type TaskContext = {
  readonly floor: Floor;
  readonly department?: Department;
  readonly member: StaffMember;
  readonly agentType: AgentType;
  readonly harness: Harness;
  readonly agentTypes: readonly AgentType[];
  readonly subTask: boolean;
  /** The library's skills its agent type uses. */
  readonly skills?: readonly Skill[];
};

export type TaskContextFailure =
  | FloorNotFoundFailure
  | StaffNotFoundFailure
  | AgentTypeNotFoundFailure
  | HarnessNotFoundFailure
  | StorageFailure;

export class TaskContextResolver {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly staff: Repository<StaffMember>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly harnesses: Repository<Harness>,
    private readonly skills?: { forType(agentType: AgentType): readonly Skill[] },
  ) {}

  async resolve(task: Task): Promise<Result<TaskContext, TaskContextFailure>> {
    const [floor, floorFailure] = await this.floors.get(task.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(task.floorId));

    const staffId = task.staffId ?? '';
    const [member, memberFailure] = await this.staff.get(staffId);
    if (memberFailure) return Fail(memberFailure);
    if (!member) return Fail(new StaffNotFoundFailure(staffId));

    const [agentType, typeFailure] = await this.agentTypes.get(member.agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    if (!agentType) return Fail(new AgentTypeNotFoundFailure(member.agentTypeId));

    const [harness, harnessFailure] = await this.harnesses.get(task.harnessId);
    if (harnessFailure) return Fail(harnessFailure);
    if (!harness) return Fail(new HarnessNotFoundFailure(task.harnessId));

    const [agentTypes, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);

    const department = findDepartment(floor, member.departmentId);
    // A skill the floor's library does not have is not the person's here.
    const skills = (this.skills?.forType(agentType) ?? []).filter((skill) => skillOnFloor(skill, floor));
    return Ok({
      floor,
      member,
      agentType,
      harness,
      agentTypes,
      subTask: task.parentTaskId !== undefined,
      ...(department ? { department } : {}),
      ...(skills.length > 0 ? { skills } : {}),
    });
  }
}
