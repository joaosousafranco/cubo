import {
  MAX_SKILL_PROPOSALS,
  MAX_TYPE_PROPOSALS,
  SKILL_STAGING,
} from '@cubo/contract/kernel/LibraryProposals';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidAgentTypeFailure } from '../../../domain/models/InvalidAgentTypeFailure';
import { InvalidSkillFailure } from '../../../domain/models/InvalidSkillFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LibraryProposalsService } from '../../../domain/services/library-proposals-service/LibraryProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/**
 * The tools a person proposes a new skill or agent type with. A proposal works at once for their task and its sub-tasks; it
 * reaches the floor's library only when the user keeps it.
 */
@Injectable()
export class LibraryTools extends ToolFamily {
  constructor(
    private readonly proposals: LibraryProposalsService,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'skills_propose',
        description:
          'Proposes a new skill for the library: how to do one kind of work, as steps a colleague follows. Write it first in ' +
          `${SKILL_STAGING}/<id>/SKILL.md in your folder (frontmatter name = the id, and description), with any scripts, ` +
          'references or templates beside it: a step that must run the same way every time belongs in a script there. You ' +
          'and your sub-tasks read it at once with skills_read, and agent types you propose may name it. The user keeps it ' +
          `for the floor or drops it with your work; at most ${MAX_SKILL_PROPOSALS} per task. Never put secrets in it.`,
        input: z.object({
          id: z
            .string()
            .describe(
              `The skill's id, in kebab-case: the name of its folder in ${SKILL_STAGING}/.`,
            ),
        }),
        run: async ({ taskId }, { id }) => {
          const [, failure] = await this.proposals.proposeSkill(
            taskId,
            id,
            await this.nameOf(taskId),
          );
          if (failure) return Fail(this.refusal(failure));
          return Ok(
            `Proposed the skill ${id.trim()}. Read it with skills_read; agent types you propose may name it in skills. ` +
              'The user keeps it for the floor or drops it with your work.',
          );
        },
      }),
      this.define({
        name: 'agent_types_propose',
        description:
          'Proposes a new agent type for work that fits nobody on the floor: write its AGENT.md (frontmatter: title, ' +
          'description, run-mode, skills, may-write, may-run, tools; then its instructions). You may delegate to it at once ' +
          'with colleagues_delegate, in this task and its sub-tasks. It never gets more permissions or office tools than ' +
          "you have, runs on your harness, and comes back in the user's review: they keep it for the floor or drop it. " +
          `At most ${MAX_TYPE_PROPOSALS} per task. Never put secrets in it.`,
        input: z.object({
          agentMd: z
            .string()
            .describe('The whole AGENT.md, starting with its --- frontmatter and a title.'),
        }),
        run: async ({ taskId }, { agentMd }) => {
          const [proposed, failure] = await this.proposals.proposeType(
            taskId,
            agentMd,
            await this.nameOf(taskId),
          );
          if (failure) return Fail(this.refusal(failure));
          const { agentType, capped } = proposed;
          const lowered =
            capped.length > 0
              ? ` It cannot have more than you have, so the office lowered: ${capped.join('; ')}.`
              : '';
          return Ok(
            `Proposed the agent type ${agentType.title}.${lowered} Delegate to it with colleagues_delegate, agentType ` +
              `"${agentType.id}". The user keeps it for the floor or drops it with your work.`,
          );
        },
      }),
    ];
  }

  private async nameOf(taskId: string): Promise<string | undefined> {
    const task = this.journal.get(taskId);
    const [person] = task?.staffId ? await this.staff.get(task.staffId) : [undefined];
    return person?.name;
  }

  private refusal(failure: unknown): ToolRefusal {
    if (isFailure(TaskNotFoundFailure)(failure)) return new ToolRefusal('This task is gone.');
    if (isFailure(InvalidSkillFailure)(failure)) {
      return new ToolRefusal(`Not proposed: ${failure.message}`);
    }
    if (isFailure(InvalidAgentTypeFailure)(failure)) {
      return new ToolRefusal(`Not proposed: ${failure.reason}`);
    }
    return new ToolRefusal('Not proposed: the office could not save it.');
  }
}
