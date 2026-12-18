import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import type { Skill } from './Skill';

/** The most skills a skills-only task may pick. */
export const MAX_TASK_SKILLS = 10;

const MAX_TITLE = 80;

/** The one-task agent type made for a task no type fits. */
@Injectable()
export class TemporaryAgentType {
  /** The type a skills-only task writes for itself: its title the skills joined, its people told to use them. */
  temporaryAgentType(input: {
    readonly id: string;
    readonly skills: readonly Pick<Skill, 'id'>[];
    readonly harnessId: string;
    readonly defaultRunMode: RunMode;
  }): AgentType {
    const ids = input.skills.map((skill) => skill.id);
    const title = ids.join(', ');
    return {
      id: `task-${input.id
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)
        .toLowerCase()}`,
      title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title,
      description: 'Does one task with the skills the user picked.',
      instructions:
        'You do one task, with the skills listed under "Your skills". Read each one before the work it covers, and follow it.',
      harnessId: input.harnessId,
      defaultRunMode: input.defaultRunMode,
      builtIn: false,
      skills: ids,
      temporary: true,
    };
  }
}
