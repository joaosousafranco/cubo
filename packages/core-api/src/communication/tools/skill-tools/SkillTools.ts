import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Skill } from '../../../domain/models/Skill';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskSkills } from '../task-skills/TaskSkills';
import { ToolFamily } from '../tool-family/ToolFamily';

type Reply = Result<string, ToolRefusal>;

/** The skills tools: a task's person reads the skills of their agent type from the office library. */
@Injectable()
export class SkillTools extends ToolFamily {
  constructor(private readonly skills: TaskSkills) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'skills_list',
        description:
          'The skills your agent type has in the office library: what each is for. Read one with skills_read.',
        input: z.object({}),
        run: async ({ taskId }): Promise<Reply> => {
          const skills = await this.skills.of(taskId);
          return skills ? Ok(this.listed(skills)) : Fail(new ToolRefusal('This task is gone.'));
        },
      }),
      this.define({
        name: 'skills_read',
        description:
          'Reads one of your skills: its whole SKILL.md, or with file one of the other files of its folder (scripts, references, templates). Follow it for the work it covers.',
        input: z.object({
          id: z.string().describe('The skill’s id, as skills_list names it.'),
          file: z
            .string()
            .optional()
            .describe('A file of the skill’s folder, by the path its SKILL.md reply names.'),
        }),
        run: async ({ taskId }, { id, file }): Promise<Reply> => {
          const skills = await this.skills.of(taskId);
          if (!skills) return Fail(new ToolRefusal('This task is gone.'));
          const skill = skills.find((one) => one.id === id.trim());
          if (!skill)
            return Fail(new ToolRefusal(`You have no skill called ${id}. ${this.listed(skills)}`));
          const note = this.skills.filesNote(skill);
          if (file === undefined) return Ok(`${skill.text}${note}`);
          const found = skill.files?.find((one) => one.path === file.trim());
          return found
            ? Ok(found.text)
            : Fail(
                new ToolRefusal(
                  `The skill ${skill.id} has no file ${file}.${note || ' It has no files.'}`,
                ),
              );
        },
      }),
    ];
  }

  private listed(skills: readonly Skill[]): string {
    return skills.length === 0
      ? 'Your agent type has no skills.'
      : `Your skills:\n${skills.map((skill) => `- ${skill.id}: ${skill.description}`).join('\n')}`;
  }
}
