import { MAX_SCENARIOS } from '@cubo/contract/kernel/Spec';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { DelegationRefusedFailure } from '../../../domain/models/DelegationRefusedFailure';
import type {
  Colleague,
  TeamworkFailure,
} from '../../../domain/services/teamwork-service/TeamworkService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TeamworkService } from '../../../domain/services/teamwork-service/TeamworkService';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The colleagues tools every task's agent has. */
@Injectable()
export class ColleagueTools extends ToolFamily {
  constructor(private readonly teamwork: TeamworkService) {
    super();
  }

  /** Who works on this floor, as the `colleagues_list` tool tells it. */
  describeColleagues(colleagues: readonly Colleague[]): string {
    if (colleagues.length === 0)
      return 'Nobody works on this floor yet. Delegate with to "new" to hire someone.';
    const lines = colleagues.map((c) => {
      const department = c.department ? `, ${c.department}` : '';
      const you = c.isYou ? ' (you)' : '';
      const tasks =
        c.openTasks === 0 ? '' : `, ${c.openTasks} open task${c.openTasks === 1 ? '' : 's'}`;
      return `- ${c.name}${you}: ${c.agentTypeId} (${c.agentTypeTitle})${department}; ${c.status}${tasks}`;
    });
    return `People on this floor:\n${lines.join('\n')}`;
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'colleagues_list',
        description:
          'Who works on this floor: name, agent type, department, and whether they are free, working or have open tasks. Use it to choose whom to give a sub-task to.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [colleagues, failure] = await this.teamwork.colleagues(taskId);
          return failure
            ? Fail(new ToolRefusal('The office could not list your colleagues.'))
            : Ok(this.describeColleagues(colleagues));
        },
      }),
      this.define({
        name: 'colleagues_delegate',
        description:
          'Give part of your task to a colleague of another agent type as a sub-task. Their report comes back to you as a ' +
          'message. `to` is your staffing choice: "anyone" (default: someone free of that type, else the least busy, else a ' +
          'hire), a colleague\'s name, or "new" (hire someone of that type). Call it before you tell the user anything was ' +
          'delegated: only an answer that starts with "Delegated" gave work out.',
        input: z.object({
          agentType: z
            .string()
            .describe(
              'The agent type that does this work: its id or title, also one you proposed in this task with agent_types_propose.',
            ),
          brief: z
            .string()
            .describe(
              'A one-line title, then everything the colleague needs: the part to do, files, constraints, findings.',
            ),
          to: z.string().optional().describe('"anyone" (default), a colleague\'s name, or "new".'),
          scenarios: z
            .array(z.string())
            .max(MAX_SCENARIOS * 2)
            .optional()
            .describe(
              "Scenario ids of your task's intended change this colleague owns; their text goes into the brief.",
            ),
        }),
        run: async ({ taskId }, input) => {
          const [text, failure] = await this.teamwork.delegate(taskId, input);
          return failure
            ? Fail(
                new ToolRefusal(
                  `Not delegated: ${this.refusalOf(failure)} Nobody else is working on it: do not tell the user it was delegated.`,
                ),
              )
            : Ok(text);
        },
      }),
      this.define({
        name: 'colleagues_dismiss',
        description:
          'Let a colleague go from your task when you no longer need them: their unfinished part is dropped without a ' +
          'report, they stop belonging to your task and leave the floor unless other work holds them. Until you dismiss ' +
          'them, a colleague whose part reported stays at their desk for as long as your task is open. ' +
          'Only an answer that starts with "Dismissed" let them go.',
        input: z.object({
          name: z.string().describe("The colleague's name, as colleagues_list shows it."),
        }),
        run: async ({ taskId }, input) => {
          const [text, failure] = await this.teamwork.dismiss(taskId, input.name);
          return failure
            ? Fail(
                new ToolRefusal(
                  `Not dismissed: ${this.refusalOf(failure)} They still work on your task.`,
                ),
              )
            : Ok(text);
        },
      }),
      this.define({
        name: 'colleagues_start_task',
        description:
          "When the office split the user's request into separate tasks, start each one with this: it becomes a task of " +
          "the user's own, apart from yours, in its own folder. The office picks who takes it; name an agent type only when " +
          'the user asked for one. Never use it for part of your own task: that is colleagues_delegate. Only an answer that ' +
          'starts with "Started" started a task.',
        input: z.object({
          prompt: z
            .string()
            .describe('A one-line title, then what to do and what done looks like.'),
          agentType: z
            .string()
            .optional()
            .describe('The agent type to take it, only when the user asked for one.'),
        }),
        run: async ({ taskId }, input) => {
          const [text, failure] = await this.teamwork.startTask(taskId, input);
          return failure
            ? Fail(
                new ToolRefusal(
                  `Not started: ${this.refusalOf(failure)} Do not tell the user it was started.`,
                ),
              )
            : Ok(text);
        },
      }),
    ];
  }

  /** Why the office refused, in words the agent reads. */
  private refusalOf(failure: TeamworkFailure): string {
    return isFailure(DelegationRefusedFailure)(failure)
      ? failure.message
      : 'The office could not save it. Try again later.';
  }
}
