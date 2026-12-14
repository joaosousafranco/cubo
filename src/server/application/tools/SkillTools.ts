import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { AgentType } from '../../domain/models/agent-type/AgentType';
import type { Floor } from '../../domain/models/floor/Floor';
import { skillOnFloor } from '../../domain/models/library/FloorLibrary';
import { parseSkill, type Skill } from '../../domain/models/library/Skill';
import type { Repository } from '../../domain/ports/Repository';
import type { SkillLibrary } from '../../domain/services/library/SkillLibrary';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

type Reply = Result<string, ToolRefusal>;

type SkillSources = {
  readonly library: Pick<SkillLibrary, 'forType'>;
  readonly journal: Pick<TaskJournal, 'get'>;
  readonly agentTypes: Repository<AgentType>;
  readonly floors: Pick<Repository<Floor>, 'get'>;
};

/** A skill offered to a task's agent as an MCP prompt, which harnesses show as a slash command. */
export type OfficePrompt = {
  readonly name: string;
  readonly description: string;
  readonly text: string;
};

/** The skills a task's person has: their agent type's, as far as the task's floor has them; none for a task gone. */
function skillsOfTask({ library, journal, agentTypes, floors }: SkillSources) {
  return async (taskId: string): Promise<readonly Skill[] | undefined> => {
    const task = journal.get(taskId);
    if (!task) return undefined;
    const [agentType] = await agentTypes.get(task.agentTypeId);
    const [floor] = await floors.get(task.floorId);
    // A skill the floor's library does not have is not the person's here.
    return agentType ? library.forType(agentType).filter((skill) => !floor || skillOnFloor(skill, floor)) : [];
  };
}

/** What the skill's folder keeps beside its SKILL.md, and how to read it. */
const filesNote = (skill: Skill) =>
  skill.files?.length
    ? `\n\n---\nThis skill's folder also has: ${skill.files.map((file) => file.path).join(', ')}. Read one with skills_read and its path as file.`
    : '';

/** The skills tools: a task's person reads the skills of their agent type from the office library. */
export function skillTools(
  library: Pick<SkillLibrary, 'forType'>,
  journal: Pick<TaskJournal, 'get'>,
  agentTypes: Repository<AgentType>,
  floors: Pick<Repository<Floor>, 'get'>,
): OfficeTool[] {
  const skillsOf = skillsOfTask({ library, journal, agentTypes, floors });
  const listed = (skills: readonly Skill[]) =>
    skills.length === 0
      ? 'Your agent type has no skills.'
      : `Your skills:\n${skills.map((skill) => `- ${skill.id}: ${skill.description}`).join('\n')}`;

  return [
    defineTool({
      name: 'skills_list',
      description: 'The skills your agent type has in the office library: what each is for. Read one with skills_read.',
      input: z.object({}),
      run: async ({ taskId }): Promise<Reply> => {
        const skills = await skillsOf(taskId);
        return skills ? Ok(listed(skills)) : Fail(new ToolRefusal('This task is gone.'));
      },
    }),
    defineTool({
      name: 'skills_read',
      description:
        'Reads one of your skills: its whole SKILL.md, or with file one of the other files of its folder (scripts, references, templates). Follow it for the work it covers.',
      input: z.object({
        id: z.string().describe('The skill’s id, as skills_list names it.'),
        file: z.string().optional().describe('A file of the skill’s folder, by the path its SKILL.md reply names.'),
      }),
      run: async ({ taskId }, { id, file }): Promise<Reply> => {
        const skills = await skillsOf(taskId);
        if (!skills) return Fail(new ToolRefusal('This task is gone.'));
        const skill = skills.find((one) => one.id === id.trim());
        if (!skill) return Fail(new ToolRefusal(`You have no skill called ${id}. ${listed(skills)}`));
        if (file === undefined) return Ok(`${skill.text}${filesNote(skill)}`);
        const found = skill.files?.find((one) => one.path === file.trim());
        return found
          ? Ok(found.text)
          : Fail(
              new ToolRefusal(`The skill ${skill.id} has no file ${file}.${filesNote(skill) || ' It has no files.'}`),
            );
      },
    }),
  ];
}

/**
 * The skills a task's person may be asked to run by name (`user-invocable`), as MCP prompts: harnesses that show prompts
 * offer each as /id. The prompt is the skill's instructions.
 */
export function skillPrompts(sources: SkillSources): (taskId: string) => Promise<readonly OfficePrompt[]> {
  const skillsOf = skillsOfTask(sources);
  return async (taskId) =>
    ((await skillsOf(taskId)) ?? [])
      .filter((skill) => skill.userInvocable)
      .map((skill) => {
        const [manifest] = parseSkill(skill.text);
        return {
          name: skill.id,
          description: skill.description,
          text: `Use your skill ${skill.id}:\n\n${manifest?.body ?? skill.text}${filesNote(skill)}`,
        };
      });
}
