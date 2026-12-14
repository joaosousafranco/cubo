import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { NotALeadTaskFailure } from '../../domain/models/lead/failures/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../domain/models/lead/failures/NotFloorDirectorFailure';
import { BLOCKED_REASONS } from '../../domain/models/lead/LeadWatch';
import { InvalidTaskTransitionFailure } from '../../domain/models/task/failures/InvalidTaskTransitionFailure';
import type { FloorDirector, LeadsView, LeadView } from '../../domain/services/lead/FloorDirector';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** The floor's leads, as the `leads_list` tool tells them to the director. */
export function describeLeads(view: LeadsView): string {
  const heading = `Leads on the floor "${view.floorName}" (you, ${view.director}, are its director):`;
  if (view.leads.length === 0) return `${heading}\nNo lead works on the floor now.`;
  return [heading, ...view.leads.map(describeLead)].join('\n');
}

function describeLead({ task, person, parts, blocked }: LeadView): string {
  const details = [
    blocked ? `looks blocked: ${BLOCKED_REASONS[blocked]}` : '',
    task.failure ? `failure: ${task.failure.message}` : '',
    task.needsReply?.length ? `${task.needsReply.length} question(s) waiting on the user` : '',
    parts.length > 0 ? `sub-tasks: ${parts.map((part) => `${part.title} (${part.status})`).join(', ')}` : '',
  ].filter(Boolean);
  const more = details.length > 0 ? `; ${details.join('; ')}` : '';
  return `- ${task.id} "${task.title}": ${person} (${task.agentTypeId}), ${task.status}${more}`;
}

/** Why the office refused the director, in words the agent reads. */
function refusalOf(failure: unknown): string {
  if (failure instanceof NotFloorDirectorFailure) return 'Only the floor director may use this tool.';
  if (failure instanceof NotALeadTaskFailure) {
    return `"${failure.taskId}" is not an open lead task of this floor. Use leads_list for their ids.`;
  }
  if (failure instanceof InvalidTaskTransitionFailure)
    return `The task is ${failure.status}: it cannot ${failure.action}.`;
  return 'The office could not do it. Try again later.';
}

/** The tools the floor director watches over the floor's leads with. Everyone sees them; only the director may use them. */
export function leadTools(director: Pick<FloorDirector, 'leads' | 'message' | 'restart'>): OfficeTool[] {
  return [
    defineTool({
      name: 'leads_list',
      description:
        "For the floor director only: the floor's open lead tasks (the people leading the user's tasks), with their " +
        'status, failures, questions waiting on the user, sub-tasks, and whether they look blocked.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [view, failure] = await director.leads(taskId);
        return failure ? Fail(new ToolRefusal(refusalOf(failure))) : Ok(describeLeads(view));
      },
    }),
    defineTool({
      name: 'leads_message',
      description:
        'For the floor director only: send a message to the person leading one of the floor’s tasks, to help them or ' +
        'pass on an instruction from the user. It goes now when they are free and waits in their queue while they work.',
      input: z.object({
        taskId: z.string().describe('The lead task, as leads_list shows it.'),
        message: z.string().describe('What to tell the lead.'),
      }),
      run: async ({ taskId }, input) => {
        const [task, failure] = await director.message(taskId, input.taskId, input.message);
        return failure
          ? Fail(new ToolRefusal(`Not sent: ${refusalOf(failure)}`))
          : Ok(`Sent to the lead of "${task.title}".`);
      },
    }),
    defineTool({
      name: 'leads_restart',
      description:
        'For the floor director only: restart a lead task that failed or was stopped, where it left off, with its ' +
        'stopped sub-tasks.',
      input: z.object({ taskId: z.string().describe('The lead task, as leads_list shows it.') }),
      run: async ({ taskId }, input) => {
        const [task, failure] = await director.restart(taskId, input.taskId);
        return failure
          ? Fail(new ToolRefusal(`Not restarted: ${refusalOf(failure)}`))
          : Ok(`Restarted "${task.title}".`);
      },
    }),
  ];
}
