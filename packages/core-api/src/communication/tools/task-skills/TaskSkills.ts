import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibrary } from '../../../domain/models/FloorLibrary';
import type { Skill } from '../../../domain/models/Skill';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../../../domain/services/skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';

/** The skills a task's person has, as the skills tools and the task's prompts offer them. */
@Injectable()
export class TaskSkills {
  constructor(
    private readonly library: SkillLibrary,
    private readonly journal: TaskJournal,
    private readonly agentTypes: AgentTypesRepository,
    private readonly floors: FloorsRepository,
    private readonly floorLibrary: FloorLibrary,
  ) {}

  /** Their agent type's skills, as far as the task's floor has them; none for a task gone. */
  async of(taskId: string): Promise<readonly Skill[] | undefined> {
    const task = this.journal.get(taskId);
    if (!task) return undefined;
    const [agentType] = await this.agentTypes.get(task.agentTypeId);
    const [floor] = await this.floors.get(task.floorId);
    // A skill the floor's library does not have is not the person's here.
    return agentType
      ? this.library
          .forType(agentType)
          .filter((skill) => !floor || this.floorLibrary.skillOnFloor(skill, floor))
      : [];
  }

  /** What the skill's folder keeps beside its SKILL.md, and how to read it. */
  filesNote(skill: Skill): string {
    return skill.files?.length
      ? `\n\n---\nThis skill's folder also has: ${skill.files.map((file) => file.path).join(', ')}. Read one with skills_read and its path as file.`
      : '';
  }
}
