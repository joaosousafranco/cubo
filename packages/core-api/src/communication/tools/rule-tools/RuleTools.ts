import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidRuleFailure } from '../../../domain/models/InvalidRuleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../../../domain/services/rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tool a person proposes a rule with: it waits for the user's OK in the attention center before it applies. */
@Injectable()
export class RuleTools extends ToolFamily {
  constructor(
    private readonly rules: RulesService,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'rules_propose',
        description:
          'Proposes a rule for this floor: an instruction every task on it starts with. Use it when the user corrects how ' +
          'the work must be done, or when the same finding keeps coming back. It waits for the user to say yes; it does ' +
          'nothing until then.',
        input: z.object({
          title: z.string().describe('A short name for the rule, at most 80 characters.'),
          rule: z.string().describe('The rule itself, written as an instruction to an agent.'),
          forMyTypeOnly: z
            .boolean()
            .optional()
            .describe(
              'True when it applies only to people of your agent type, not to everyone on the floor.',
            ),
        }),
        run: async ({ taskId }, { title, rule, forMyTypeOnly }) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
          const [added, failure] = await this.rules.add({
            kind: 'instruction',
            title,
            text: rule,
            floorId: task.floorId,
            ...(forMyTypeOnly ? { agentTypeId: task.agentTypeId } : {}),
            proposedBy: { name: person?.name ?? 'A colleague', taskId },
            suggested: true,
          });
          if (failure) {
            const why = isFailure(InvalidRuleFailure)(failure)
              ? failure.message
              : 'The office could not save it.';
            return Fail(new ToolRefusal(`Not proposed: ${why}`));
          }
          return Ok(
            `Proposed the rule "${added.title}". It applies once the user says yes in the attention center.`,
          );
        },
      }),
    ];
  }
}
