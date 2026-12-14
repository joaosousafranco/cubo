import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { InvalidRuleFailure } from '../../domain/models/rule/failures/InvalidRuleFailure';
import type { StaffMember } from '../../domain/models/staff/StaffMember';
import type { Repository } from '../../domain/ports/Repository';
import type { RulesService } from '../../domain/services/rules/RulesService';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** The tool a person proposes a rule with: it waits for the user's OK in the attention center before it applies. */
export function ruleTools(
  rules: Pick<RulesService, 'add'>,
  journal: Pick<TaskJournal, 'get'>,
  staff: Pick<Repository<StaffMember>, 'get'>,
): OfficeTool[] {
  return [
    defineTool({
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
          .describe('True when it applies only to people of your agent type, not to everyone on the floor.'),
      }),
      run: async ({ taskId }, { title, rule, forMyTypeOnly }) => {
        const task = journal.get(taskId);
        if (!task) return Fail(new ToolRefusal('This task is gone.'));
        const [person] = task.staffId ? await staff.get(task.staffId) : [undefined];
        const [added, failure] = await rules.add({
          kind: 'instruction',
          title,
          text: rule,
          floorId: task.floorId,
          ...(forMyTypeOnly ? { agentTypeId: task.agentTypeId } : {}),
          proposedBy: { name: person?.name ?? 'A colleague', taskId },
          suggested: true,
        });
        if (failure) {
          const why = failure instanceof InvalidRuleFailure ? failure.message : 'The office could not save it.';
          return Fail(new ToolRefusal(`Not proposed: ${why}`));
        }
        return Ok(`Proposed the rule "${added.title}". It applies once the user says yes in the attention center.`);
      },
    }),
  ];
}
