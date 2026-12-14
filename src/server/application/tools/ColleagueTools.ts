import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { DelegationRefusedFailure } from '../../domain/models/teamwork/failures/DelegationRefusedFailure';
import type { Colleague, TeamworkFailure, TeamworkService } from '../../domain/services/teamwork/TeamworkService';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** Who works on this floor, as the `colleagues_list` tool tells it. */
export function describeColleagues(colleagues: readonly Colleague[]): string {
  if (colleagues.length === 0) return 'Nobody works on this floor yet. Delegate with to "new" to hire someone.';
  const lines = colleagues.map((c) => {
    const department = c.department ? `, ${c.department}` : '';
    const you = c.isYou ? ' (you)' : '';
    const tasks = c.openTasks === 0 ? '' : `, ${c.openTasks} open task${c.openTasks === 1 ? '' : 's'}`;
    return `- ${c.name}${you}: ${c.agentTypeId} (${c.agentTypeTitle})${department}; ${c.status}${tasks}`;
  });
  return `People on this floor:\n${lines.join('\n')}`;
}

/** The colleagues tools every task's agent has. */
export function colleagueTools(
  teamwork: Pick<TeamworkService, 'colleagues' | 'delegate' | 'dismiss' | 'startTask'>,
): OfficeTool[] {
  return [
    defineTool({
      name: 'colleagues_list',
      description:
        'Who works on this floor: name, agent type, department, and whether they are free, working or have open tasks. Use it to choose whom to give a sub-task to.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [colleagues, failure] = await teamwork.colleagues(taskId);
        return failure
          ? Fail(new ToolRefusal('The office could not list your colleagues.'))
          : Ok(describeColleagues(colleagues));
      },
    }),
    defineTool({
      name: 'colleagues_delegate',
      description:
        'Give part of your task to a colleague of another agent type as a sub-task. Their report comes back to you as a ' +
        'message. `to` is your staffing choice: "anyone" (default: someone free of that type, else the least busy, else a ' +
        'hire), a colleague\'s name, or "new" (hire someone of that type). Call it before you tell the user anything was ' +
        'delegated: only an answer that starts with "Delegated" gave work out.',
      input: z.object({
        agentType: z.string().describe('The agent type that does this work: its id or title.'),
        brief: z
          .string()
          .describe(
            'A one-line title, then everything the colleague needs: the part to do, files, constraints, findings.',
          ),
        to: z.string().optional().describe('"anyone" (default), a colleague\'s name, or "new".'),
      }),
      run: async ({ taskId }, input) => {
        const [text, failure] = await teamwork.delegate(taskId, input);
        return failure
          ? Fail(
              new ToolRefusal(
                `Not delegated: ${refusalOf(failure)} Nobody else is working on it: do not tell the user it was delegated.`,
              ),
            )
          : Ok(text);
      },
    }),
    defineTool({
      name: 'colleagues_dismiss',
      description:
        'Let a colleague go from your task when you no longer need them: their unfinished part is dropped without a ' +
        'report, they stop belonging to your task and go to the lounge. Until you dismiss them, a colleague whose part ' +
        'reported stays at their desk for as long as your task is open. To bring them back, delegate to them by name. ' +
        'Only an answer that starts with "Dismissed" let them go.',
      input: z.object({ name: z.string().describe("The colleague's name, as colleagues_list shows it.") }),
      run: async ({ taskId }, input) => {
        const [text, failure] = await teamwork.dismiss(taskId, input.name);
        return failure
          ? Fail(new ToolRefusal(`Not dismissed: ${refusalOf(failure)} They still work on your task.`))
          : Ok(text);
      },
    }),
    defineTool({
      name: 'colleagues_start_task',
      description:
        "When the office split the user's request into separate tasks, start each one with this: it becomes a task of " +
        "the user's own, apart from yours, in its own folder. The office picks who takes it; name an agent type only when " +
        'the user asked for one. Never use it for part of your own task: that is colleagues_delegate. Only an answer that ' +
        'starts with "Started" started a task.',
      input: z.object({
        prompt: z.string().describe('A one-line title, then what to do and what done looks like.'),
        agentType: z.string().optional().describe('The agent type to take it, only when the user asked for one.'),
      }),
      run: async ({ taskId }, input) => {
        const [text, failure] = await teamwork.startTask(taskId, input);
        return failure
          ? Fail(new ToolRefusal(`Not started: ${refusalOf(failure)} Do not tell the user it was started.`))
          : Ok(text);
      },
    }),
  ];
}

/** Why the office refused, in words the agent reads. */
function refusalOf(failure: TeamworkFailure): string {
  return failure instanceof DelegationRefusedFailure
    ? failure.message
    : 'The office could not save it. Try again later.';
}
