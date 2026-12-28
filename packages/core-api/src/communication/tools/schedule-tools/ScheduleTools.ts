import { Fail, type Failure, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { InvalidRepeatFailure } from '../../../domain/models/InvalidRepeatFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MAX_REPEAT_SECONDS, MIN_REPEAT_SECONDS, Repeat } from '../../../domain/models/Repeat';
import type { Task } from '../../../domain/models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../../domain/ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventTriggerProposals } from '../../../domain/services/event-trigger-proposals/EventTriggerProposals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { LimitRefusal } from '../office-tool/LimitRefusal';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

type Reply = Result<string, ToolRefusal>;

/**
 * The schedule tools every task of the user's has, to repeat itself: whether it repeats is its person's decision. The user
 * sees it on the task and can pause it, run it now or end it.
 */
@Injectable()
export class ScheduleTools extends ToolFamily {
  constructor(
    private readonly repeats: TaskRepeats,
    private readonly access: TaskTerminalAccess,
    private readonly clock: Clock,
    private readonly repeat: Repeat,
    private readonly proposals: EventTriggerProposals,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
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
          everySeconds: this.seconds('Seconds from the end of each turn to the next run'),
          check: z
            .string()
            .optional()
            .describe(
              'A shell command that prints the state to compare, e.g. `gh pr view 42 --json state,reviews`.',
            ),
          eventSourceId: z.string().optional().describe('Start on its events; user OKs'),
        }),
        run: async ({ taskId }, { instruction, everySeconds, check, eventSourceId }) => {
          const command = check?.trim();
          const [, unreadable] = this.proposals.readableCheck(command ?? '');
          if (unreadable) return this.refuse(`Not scheduled: ${unreadable.message}`);
          let checkApproved = false;
          if (
            command &&
            !this.proposals.waitsForUser(taskId, { instruction, everySeconds, check: command })
          ) {
            const { allowed, limit, unasked } = await this.access.decide(
              taskId,
              'Run a check before each scheduled run',
              `${command}\n\nThe office runs this in the task’s folder before each run, and starts the run only when what it prints changed.`,
            );
            if (!allowed) {
              if (unasked !== undefined) return this.refuse(`Not scheduled: ${unasked}`);
              return this.refuse(
                limit === undefined
                  ? 'Not scheduled: the user did not allow the check. Schedule it without one, or ask them.'
                  : `Not scheduled: ${new LimitRefusal(limit).message}`,
              );
            }
            checkApproved = true;
          }
          const [scheduled, failure] = await this.proposals.fromAgent(taskId, {
            instruction,
            everySeconds,
            ...(command ? { check: command, checkApproved } : {}),
            ...(eventSourceId ? { eventSourceId } : {}),
          });
          if (failure) return this.refuse(`Not scheduled: ${this.why(failure)}`);
          return this.said('Scheduled. ', 'Not scheduled', Ok(scheduled.task), scheduled.waiting);
        },
      }),
      this.define({
        name: 'schedule_next',
        description:
          'Choose when only the next run of this repeating task is: `seconds` after this turn ends. The runs after it keep ' +
          'the interval. Use it to slow down while nothing happens.',
        input: z.object({
          seconds: this.seconds('Seconds from the end of this turn to the next run'),
        }),
        run: async ({ taskId }, input) =>
          this.said('Changed. ', 'Not changed', this.repeats.nextIn(taskId, input.seconds)),
      }),
      this.define({
        name: 'schedule_stop',
        description:
          'End the repeat of this task, when the work is over or the user asks. The task and its conversation stay. ' +
          'Not for an automation that starts on events: only the user can end that one, from the console.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [, failure] = this.repeats.stop(taskId, 'agent');
          return failure
            ? this.refuse(`Not stopped: ${this.why(failure)}`)
            : this.reply('Stopped: this task repeats no more.');
        },
      }),
      this.define({
        name: 'schedule_status',
        description:
          'Whether this task repeats, how often, what each run does, when the next run is and how many ran.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [status, failure] = this.repeats.status(taskId);
          return failure ? this.refuse(this.why(failure)) : this.reply(status);
        },
      }),
    ];
  }

  private seconds(what: string) {
    return z
      .number()
      .int()
      .min(MIN_REPEAT_SECONDS)
      .max(MAX_REPEAT_SECONDS)
      .describe(`${what}, ${MIN_REPEAT_SECONDS} to ${MAX_REPEAT_SECONDS} (a day).`);
  }

  private said(
    lead: string,
    refused: string,
    [task, failure]: Result<Task, Failure>,
    waiting: { readonly trigger: boolean; readonly change: boolean } = {
      trigger: false,
      change: false,
    },
  ): Reply {
    if (failure) return this.refuse(`${refused}: ${this.why(failure)}`);
    const held = [
      waiting.trigger
        ? ' The event trigger waits for the user’s OK; until then it repeats on its schedule.'
        : '',
      waiting.change
        ? ' The change to what it does waits for the user’s OK; the old instruction, check and interval stay until then.'
        : '',
    ].join('');
    return this.reply(`${lead}${this.repeat.describeRepeat(task, this.clock.now())}${held}`);
  }

  private refuse(text: string): Reply {
    return Fail(new ToolRefusal(text));
  }

  private reply(text: string): Reply {
    return Ok(text);
  }

  private why(failure: Failure): string {
    return isFailure(InvalidRepeatFailure)(failure) ? failure.message : 'This task is gone.';
  }
}
