import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidTaskTransitionFailure } from '../../../domain/models/InvalidTaskTransitionFailure';
import { BLOCKED_REASONS } from '../../../domain/models/LeadWatch';
import { NotALeadTaskFailure } from '../../../domain/models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../../domain/models/NotFloorDirectorFailure';
import type { LeadsView, LeadView } from '../../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tools the floor director watches over the floor's leads with. Everyone sees them; only the director may use them. */
@Injectable()
export class LeadTools extends ToolFamily {
  constructor(private readonly director: FloorDirector) {
    super();
  }

  /** The floor's leads, as the `leads_list` tool tells them to the director. */
  describeLeads(view: LeadsView): string {
    const heading = `Leads on the floor "${view.floorName}" (you, ${view.director}, are its director):`;
    if (view.leads.length === 0) return `${heading}\nNo lead works on the floor now.`;
    return [heading, ...view.leads.map((lead) => this.describeLead(lead))].join('\n');
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'leads_list',
        description:
          "For the floor director only: the floor's open lead tasks (the people leading the user's tasks), with their " +
          'status, failures, questions waiting on the user, sub-tasks, and whether they look blocked.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [view, failure] = await this.director.leads(taskId);
          return failure
            ? Fail(new ToolRefusal(this.refusalOf(failure)))
            : Ok(this.describeLeads(view));
        },
      }),
      this.define({
        name: 'leads_message',
        description:
          'For the floor director only: send a message to the person leading one of the floor’s tasks, to help them or ' +
          'pass on an instruction from the user. It goes now when they are free and waits in their queue while they work.',
        input: z.object({
          taskId: z.string().describe('The lead task, as leads_list shows it.'),
          message: z.string().describe('What to tell the lead.'),
        }),
        run: async ({ taskId }, input) => {
          const [task, failure] = await this.director.message(taskId, input.taskId, input.message);
          return failure
            ? Fail(new ToolRefusal(`Not sent: ${this.refusalOf(failure)}`))
            : Ok(`Sent to the lead of "${task.title}".`);
        },
      }),
      this.define({
        name: 'leads_restart',
        description:
          'For the floor director only: restart a lead task that failed or was stopped, where it left off, with its ' +
          'stopped sub-tasks.',
        input: z.object({ taskId: z.string().describe('The lead task, as leads_list shows it.') }),
        run: async ({ taskId }, input) => {
          const [task, failure] = await this.director.restart(taskId, input.taskId);
          return failure
            ? Fail(new ToolRefusal(`Not restarted: ${this.refusalOf(failure)}`))
            : Ok(`Restarted "${task.title}".`);
        },
      }),
    ];
  }

  private describeLead({ task, person, parts, blocked }: LeadView): string {
    const details = [
      blocked ? `looks blocked: ${BLOCKED_REASONS[blocked]}` : '',
      task.failure ? `failure: ${task.failure.message}` : '',
      task.needsReply?.length ? `${task.needsReply.length} question(s) waiting on the user` : '',
      parts.length > 0
        ? `sub-tasks: ${parts.map((part) => `${part.title} (${part.status})`).join(', ')}`
        : '',
    ].filter(Boolean);
    const more = details.length > 0 ? `; ${details.join('; ')}` : '';
    return `- ${task.id} "${task.title}": ${person} (${task.agentTypeId}), ${task.status}${more}`;
  }

  /** Why the office refused the director, in words the agent reads. */
  private refusalOf(failure: unknown): string {
    if (isFailure(NotFloorDirectorFailure)(failure))
      return 'Only the floor director may use this tool.';
    if (isFailure(NotALeadTaskFailure)(failure)) {
      return `"${failure.taskId}" is not an open lead task of this floor. Use leads_list for their ids.`;
    }
    if (isFailure(InvalidTaskTransitionFailure)(failure)) {
      return `The task is ${failure.status}: it cannot ${failure.action}.`;
    }
    return 'The office could not do it. Try again later.';
  }
}
