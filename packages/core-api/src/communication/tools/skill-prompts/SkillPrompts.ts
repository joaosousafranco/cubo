import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from '../../../domain/models/SkillFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskSkills } from '../task-skills/TaskSkills';

/** A skill offered to a task's agent as an MCP prompt, which harnesses show as a slash command. */
export type OfficePrompt = {
  readonly name: string;
  readonly description: string;
  readonly text: string;
};

/**
 * The skills a task's person may be asked to run by name (`user-invocable`), as MCP prompts: harnesses that show prompts
 * offer each as /id. The prompt is the skill's instructions.
 */
@Injectable()
export class SkillPrompts {
  constructor(
    private readonly skills: TaskSkills,
    private readonly skillFiles: SkillFiles,
  ) {}

  async promptsFor(taskId: string): Promise<readonly OfficePrompt[]> {
    return ((await this.skills.of(taskId)) ?? [])
      .filter((skill) => skill.userInvocable)
      .map((skill) => {
        const [manifest] = this.skillFiles.parseSkill(skill.text);
        return {
          name: skill.id,
          description: skill.description,
          text: `Use your skill ${skill.id}:\n\n${manifest?.body ?? skill.text}${this.skills.filesNote(skill)}`,
        };
      });
  }
}
