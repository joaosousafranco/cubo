import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { InvalidRepeatFailure } from '../../domain/models/task/failures/InvalidRepeatFailure';
import { describeRepeat, MAX_REPEAT_SECONDS, MIN_REPEAT_SECONDS } from '../../domain/models/task/Repeat';
import type { Task } from '../../domain/models/task/Task';
import type { Clock } from '../../domain/ports/System';
import type { TaskRepeats } from '../../domain/services/repeats/TaskRepeats';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';
import type { TerminalAccess } from './TerminalTools';

const seconds = (what: string) =>
  z
    .number()
    .int()
    .min(MIN_REPEAT_SECONDS)
    .max(MAX_REPEAT_SECONDS)
    .describe(`${what}, ${MIN_REPEAT_SECONDS} to ${MAX_REPEAT_SECONDS} (a day).`);

type Reply = Result<string, ToolRefusal>;
const refuse = (text: string): Reply => Fail(new ToolRefusal(text));
const reply = (text: string): Reply => Ok(text);

const why = (failure: Failure) => (failure instanceof InvalidRepeatFailure ? failure.message : 'This task is gone.');

/**
 * The schedule tools every task of the user's has, to repeat itself: whether it repeats is its person's decision. The user
 * sees it on the task and can pause it, run it now or end it.
 */
export function scheduleTools(
  repeats: Pick<TaskRepeats, 'schedule' | 'nextIn' | 'stop' | 'status'>,
  access: Pick<TerminalAccess, 'approve'>,
  clock: Clock,
): OfficeTool[] {
  const said = (lead: string, refused: string, [task, failure]: Result<Task, Failure>): Reply =>
    failure ? refuse(`${refused}: ${why(failure)}`) : reply(`${lead}${describeRepeat(task, clock.now())}`);

  return [
    defineTool({
      name: 'schedule_repeat',
      description:
        'Repeat this task on a schedule, for work done again and again: check something every few minutes, watch a ' +
        'channel and answer what comes in, run a report each hour. Do one round now, call this, then end your turn. After ' +
        'each turn, once `everySeconds` pass, the office sends `instruction` back to you in this conversation as ' +
        '"[Scheduled run N] …". Write the instruction to stand on its own: what to look at, what to do with what you find, ' +
        'what to leave alone; carry what you need from run to run (the last item seen, a count) in its words and call this ' +
        'again when it changes, which replaces the repeat. Each run: do the round, say briefly what you did or that nothing ' +
        'changed, end the turn. Never wait, sleep or loop inside a turn, and do not use your harness’s own timers: they end ' +
        'when the office closes; this lasts. No run starts while you wait for the user’s reply, so ask only when the runs ' +
        'cannot go on without them. With `check`, a shell command run in this task’s folder before each run (the user ' +
        'approves it once), the office runs it without you and wakes you only when what it prints changed, with that ' +
        'output; while nothing changes the checks slow down. A sub-task cannot repeat.',
      input: z.object({
        instruction: z.string().describe('What to do at each run, on its own.'),
        everySeconds: seconds('Seconds from the end of each turn to the next run'),
        check: z
          .string()
          .optional()
          .describe('A shell command that prints the state to compare, e.g. `gh pr view 42 --json state,reviews`.'),
      }),
      run: async ({ taskId }, { instruction, everySeconds, check }) => {
        const command = check?.trim();
        if (command) {
          const allowed = await access.approve(
            taskId,
            'Run a check before each scheduled run',
            `${command}\n\nThe office runs this in the task’s folder before each run, and starts the run only when what it prints changed.`,
          );
          if (!allowed) {
            return refuse('Not scheduled: the user did not allow the check. Schedule it without one, or ask them.');
          }
        }
        return said(
          'Scheduled. ',
          'Not scheduled',
          repeats.schedule(taskId, { instruction, everySeconds, ...(command ? { check: command } : {}) }),
        );
      },
    }),
    defineTool({
      name: 'schedule_next',
      description:
        'Choose when only the next run of this repeating task is: `seconds` after this turn ends. The runs after it keep ' +
        'the interval. Use it to slow down while nothing happens.',
      input: z.object({ seconds: seconds('Seconds from the end of this turn to the next run') }),
      run: async ({ taskId }, input) => said('Changed. ', 'Not changed', repeats.nextIn(taskId, input.seconds)),
    }),
    defineTool({
      name: 'schedule_stop',
      description:
        'End the repeat of this task, when the work is over or the user asks. The task and its conversation stay.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [, failure] = repeats.stop(taskId);
        return failure ? refuse(`Not stopped: ${why(failure)}`) : reply('Stopped: this task repeats no more.');
      },
    }),
    defineTool({
      name: 'schedule_status',
      description: 'Whether this task repeats, how often, what each run does, when the next run is and how many ran.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [status, failure] = repeats.status(taskId);
        return failure ? refuse(why(failure)) : reply(status);
      },
    }),
  ];
}
