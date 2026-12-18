import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import type { Department, Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibrary } from '../../models/FloorLibrary';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorRules } from '../../models/FloorRules';
import type { Harness } from '../../models/Harness';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import type { Skill } from '../../models/Skill';
import type { StaffMember } from '../../models/StaffMember';
import { StaffNotFoundFailure } from '../../models/StaffNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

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

/** What a task's session is opened with: its floor, its person, their agent type, harness and skills. */
@Injectable()
export class TaskContextResolver {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly harnesses: HarnessesRepository,
    private readonly skills: SkillLibrary,
    private readonly floorRules: FloorRules,
    private readonly floorLibrary: FloorLibrary,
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

    const department = this.floorRules.findDepartment(floor, member.departmentId);
    // A skill the floor's library does not have is not the person's here.
    const skills = this.skills
      .forType(agentType)
      .filter((skill) => this.floorLibrary.skillOnFloor(skill, floor));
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
