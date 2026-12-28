import {
  type AutomationTrigger,
  MAX_TRIGGER_PATHS,
  type OfficeHours,
} from '@cubo/contract/kernel/Automations';
import {
  type EventCondition,
  type EventTrigger,
  MAX_EVENT_CONDITION_VALUE,
  MAX_EVENT_CONDITIONS,
  MAX_EVENT_FIELDS,
  MAX_EVENT_ROUNDS_PER_HOUR,
  MAX_EVENT_TYPES,
  MIN_EVENT_ROUNDS_PER_HOUR,
} from '@cubo/contract/kernel/EventSources';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidRepeatFailure } from './InvalidRepeatFailure';
import type { Task } from './Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from './TaskLifecycle';
import type { TaskRepeat } from './TaskRepeat';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeatRounds } from './TaskRepeatRounds';

export type { TaskRepeat } from './TaskRepeat';

/** The shortest wait between runs: a check every half minute at most. */
export const MIN_REPEAT_SECONDS = 30;
/** The longest wait between runs: a day. */
export const MAX_REPEAT_SECONDS = 86_400;
export const REPEAT_TEXT_MAX = 2000;
/** While a check finds nothing new, the next one waits longer, up to this many intervals. */
export const MAX_QUIET_BACKOFF = 8;
/** A repeat whose run was cut off when the office closed runs again this long after it starts. */
export const RESUME_DELAY_SECONDS = 10;
export const RUN_PREFIX = '[Scheduled run ';
/** What an event round's message starts with, before its number. */
export const EVENT_RUN_PREFIX = '[Event run ';
/** The longest event type and field name an automation keeps. */
export const EVENT_NAME_MAX = 200;
/** Rounds missed while the office slept are noted up to this many; one round then catches up for all of them. */
export const MAX_MISSED_ROUNDS = 10;
/** What a passing failing-check trigger keeps, to tell the next failure apart. */
export const CHECK_PASSED = 'passed';
/** What a failing-check trigger keeps before what its check printed. */
export const CHECK_FAILED = 'failed\n';
/** What a repeat keeps before why the office did not run its check: a NUL, taken off the front of what a check prints. */
export const CHECK_REFUSED = '\0';

type Repeating = Task & { readonly repeat: TaskRepeat };

/** Changes to a repeat; `undefined` takes the value away. */
type RepeatChanges = { readonly [K in keyof TaskRepeat]?: TaskRepeat[K] | undefined };
const NOT_REPEATING = 'This task does not repeat.';
/**
 * The person decided to repeat the task: from the end of each turn, after `everySeconds`, the office sends `instruction` to
 * it again. Replaces an earlier repeat. A sub-task cannot repeat: its reply goes to the colleague who gave it.
 */
export type RepeatInput = {
  readonly instruction: string;
  readonly everySeconds: number;
  readonly check?: string;
  readonly trigger?: AutomationTrigger;
  readonly hours?: OfficeHours;
  /** Also start a round when a matching event arrives. */
  readonly onEvent?: EventTrigger;
};
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Schedules, runs, pauses and describes a task that repeats. */
@Injectable()
export class Repeat {
  constructor(
    private readonly taskLifecycle: TaskLifecycle,
    private readonly taskRepeatRounds: TaskRepeatRounds,
    private readonly officeClock: OfficeClock,
  ) {}

  private between(task: Task) {
    return task.status === 'idle' || task.status === 'stopped';
  }

  private outOfRange(seconds: number) {
    return !Number.isInteger(seconds) ||
      seconds < MIN_REPEAT_SECONDS ||
      seconds > MAX_REPEAT_SECONDS
      ? new InvalidRepeatFailure(
          `Choose a whole number of seconds between ${MIN_REPEAT_SECONDS} and ${MAX_REPEAT_SECONDS} (a day); ${seconds} is out of range.`,
        )
      : undefined;
  }

  private changed(task: Task, repeat: TaskRepeat, changes: RepeatChanges, now: string): Repeating {
    const next = { ...repeat, ...changes };
    return {
      ...task,
      repeat: {
        instruction: next.instruction,
        everySeconds: next.everySeconds,
        paused: next.paused,
        runs: next.runs,
        quietRuns: next.quietRuns,
        ...(next.nextRunAt !== undefined ? { nextRunAt: next.nextRunAt } : {}),
        ...(next.nextInSeconds !== undefined ? { nextInSeconds: next.nextInSeconds } : {}),
        ...(next.lastRunAt !== undefined ? { lastRunAt: next.lastRunAt } : {}),
        ...(next.check !== undefined ? { check: next.check } : {}),
        ...(next.checkLast !== undefined ? { checkLast: next.checkLast } : {}),
        ...(next.trigger !== undefined ? { trigger: next.trigger } : {}),
        ...(next.hours !== undefined ? { hours: next.hours } : {}),
        ...(next.onEvent !== undefined ? { onEvent: next.onEvent } : {}),
        ...(next.eventRuns !== undefined ? { eventRuns: next.eventRuns } : {}),
        ...(next.rounds !== undefined ? { rounds: next.rounds } : {}),
        ...(next.roundTokensFrom !== undefined ? { roundTokensFrom: next.roundTokensFrom } : {}),
      },
      updatedAt: now,
    };
  }

  /** Why the trigger cannot be kept, if it cannot; its paths trimmed. */
  private triggerOf(
    trigger: AutomationTrigger | undefined,
  ): Result<AutomationTrigger | undefined, InvalidRepeatFailure> {
    if (!trigger || trigger.kind === 'schedule') return Ok(undefined);
    if (trigger.kind === 'app') {
      const appId = trigger.appId.trim();
      const command = trigger.command.trim();
      return appId && command
        ? Ok({ kind: 'app', appId, command })
        : Fail(new InvalidRepeatFailure('Choose the app command whose output starts a round.'));
    }
    if (trigger.kind === 'failingCheck') {
      return trigger.ruleId.trim()
        ? Ok({ kind: 'failingCheck', ruleId: trigger.ruleId.trim() })
        : Fail(new InvalidRepeatFailure('Choose the check whose failure starts a round.'));
    }
    const paths = [...new Set(trigger.paths.map((path) => path.trim()).filter(Boolean))];
    if (paths.length === 0 || paths.length > MAX_TRIGGER_PATHS) {
      return Fail(
        new InvalidRepeatFailure(`Watch 1 to ${MAX_TRIGGER_PATHS} paths in the floor's folder.`),
      );
    }
    if (
      paths.some(
        (path) =>
          path.startsWith('/') || /^[a-z]:/i.test(path) || path.split(/[\\/]/).includes('..'),
      )
    ) {
      return Fail(
        new InvalidRepeatFailure(
          "Give each path inside the floor's folder, as it is written from there.",
        ),
      );
    }
    return Ok({ kind: 'files', paths });
  }

  private hoursOf(
    hours: OfficeHours | undefined,
  ): Result<OfficeHours | undefined, InvalidRepeatFailure> {
    if (!hours) return Ok(undefined);
    const days = [...new Set(hours.days)]
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      .sort();
    const minute = (value: number) => Number.isInteger(value) && value >= 0 && value <= 1440;
    if (days.length === 0 || !minute(hours.from) || !minute(hours.to) || hours.from >= hours.to) {
      return Fail(
        new InvalidRepeatFailure(
          'Office hours need at least one day and a start before their end.',
        ),
      );
    }
    return Ok({ days, from: hours.from, to: hours.to });
  }

  /** The event trigger as it can be kept: its source, its types and fields trimmed and without repeats. */
  private onEventOf(
    onEvent: EventTrigger | undefined,
  ): Result<EventTrigger | undefined, InvalidRepeatFailure> {
    if (!onEvent) return Ok(undefined);
    const names = (list: readonly string[]) => [
      ...new Set(list.map((name) => name.trim()).filter(Boolean)),
    ];
    const sourceId = onEvent.sourceId.trim();
    const types = names(onEvent.types);
    const fields = names(onEvent.fields ?? []);
    if (!sourceId)
      return Fail(new InvalidRepeatFailure('Choose the event source that starts a round.'));
    if (types.length === 0) return Fail(new InvalidRepeatFailure('Choose at least one event type'));
    if (types.length > MAX_EVENT_TYPES)
      return Fail(new InvalidRepeatFailure(`Choose at most ${MAX_EVENT_TYPES} event types.`));
    if (fields.length > MAX_EVENT_FIELDS)
      return Fail(new InvalidRepeatFailure(`Let at most ${MAX_EVENT_FIELDS} fields through.`));
    if ([...types, ...fields].some((name) => name.length > EVENT_NAME_MAX))
      return Fail(
        new InvalidRepeatFailure(
          `Keep each event type and field under ${EVENT_NAME_MAX} characters.`,
        ),
      );
    const [conditions, badConditions] = this.conditionsOf(onEvent.conditions);
    if (badConditions) return Fail(badConditions);
    const perHour = onEvent.roundsPerHour;
    if (
      perHour !== undefined &&
      !(
        Number.isInteger(perHour) &&
        perHour >= MIN_EVENT_ROUNDS_PER_HOUR &&
        perHour <= MAX_EVENT_ROUNDS_PER_HOUR
      )
    )
      return Fail(
        new InvalidRepeatFailure(
          `Allow between ${MIN_EVENT_ROUNDS_PER_HOUR} and ${MAX_EVENT_ROUNDS_PER_HOUR} event rounds an hour.`,
        ),
      );
    return Ok({
      sourceId,
      types,
      ...(conditions.length > 0 ? { conditions } : {}),
      ...(fields.length > 0 ? { fields } : {}),
      ...(perHour !== undefined ? { roundsPerHour: perHour } : {}),
    });
  }

  /** The conditions as they can be kept: a field and a value each, the field trimmed, at most five. */
  private conditionsOf(
    conditions: readonly EventCondition[] | undefined,
  ): Result<readonly EventCondition[], InvalidRepeatFailure> {
    const given = (conditions ?? []).map((condition) => ({
      ...condition,
      field: condition.field.trim(),
    }));
    if (given.length > MAX_EVENT_CONDITIONS)
      return Fail(new InvalidRepeatFailure(`Use at most ${MAX_EVENT_CONDITIONS} conditions.`));
    if (given.some((condition) => !condition.field || !condition.value))
      return Fail(new InvalidRepeatFailure('Give each condition a field and a value.'));
    if (
      given.some(
        (condition) =>
          condition.field.length > EVENT_NAME_MAX ||
          condition.value.length > MAX_EVENT_CONDITION_VALUE,
      )
    )
      return Fail(
        new InvalidRepeatFailure(
          `Keep each condition’s field under ${EVENT_NAME_MAX} characters and its value under ${MAX_EVENT_CONDITION_VALUE}.`,
        ),
      );
    return Ok(given);
  }

  /** What an automation does, how often, its check, trigger and hours, as they can be kept; why not, when they cannot. */
  readRepeatInput(input: RepeatInput): Result<RepeatInput, InvalidRepeatFailure> {
    const instruction = input.instruction.trim();
    if (!instruction) return Fail(new InvalidRepeatFailure('Say what to do at each run.'));
    if (instruction.length > REPEAT_TEXT_MAX) {
      return Fail(
        new InvalidRepeatFailure(
          `Keep what to do at each run under ${REPEAT_TEXT_MAX} characters.`,
        ),
      );
    }
    const range = this.outOfRange(input.everySeconds);
    if (range) return Fail(range);
    const check = input.check?.trim() || undefined;
    if (check && check.length > REPEAT_TEXT_MAX) {
      return Fail(
        new InvalidRepeatFailure(`Keep the check command under ${REPEAT_TEXT_MAX} characters.`),
      );
    }
    const [trigger, badTrigger] = this.triggerOf(input.trigger);
    if (badTrigger) return Fail(badTrigger);
    const [hours, badHours] = this.hoursOf(input.hours);
    if (badHours) return Fail(badHours);
    const [onEvent, badEvent] = this.onEventOf(input.onEvent);
    if (badEvent) return Fail(badEvent);
    return Ok({
      instruction,
      everySeconds: input.everySeconds,
      ...(check ? { check } : {}),
      ...(trigger ? { trigger } : {}),
      ...(hours ? { hours } : {}),
      ...(onEvent ? { onEvent } : {}),
    });
  }

  scheduleRepeat(
    task: Task,
    input: RepeatInput,
    now: string,
  ): Result<Repeating, InvalidRepeatFailure> {
    if (this.taskLifecycle.isSubTask(task)) {
      return Fail(
        new InvalidRepeatFailure(
          'A sub-task cannot repeat: your reply goes to the colleague who gave you this work, who can repeat theirs.',
        ),
      );
    }
    if (!this.taskLifecycle.isOpen(task))
      return Fail(new InvalidRepeatFailure('A closed task cannot repeat.'));
    const [read, invalid] = this.readRepeatInput(input);
    if (invalid) return Fail(invalid);
    const { instruction, check, trigger, hours, onEvent } = read;
    const fresh: TaskRepeat = {
      instruction,
      everySeconds: input.everySeconds,
      paused: false,
      runs: task.repeat?.runs ?? 0,
      quietRuns: 0,
    };
    return Ok(
      this.changed(
        task,
        fresh,
        {
          check,
          trigger,
          hours,
          onEvent,
          eventRuns: task.repeat?.eventRuns,
          rounds: task.repeat?.rounds,
          nextRunAt: this.taskLifecycle.isActive(task)
            ? undefined
            : this.taskRepeatRounds.later(now, input.everySeconds),
        },
        now,
      ),
    );
  }

  /** Only the next run, `seconds` after the turn under way ends (or from now, between turns); the ones after keep the interval. */
  repeatNextIn(task: Task, seconds: number, now: string): Result<Repeating, InvalidRepeatFailure> {
    if (!task.repeat)
      return Fail(new InvalidRepeatFailure('This task does not repeat: schedule it first.'));
    const range = this.outOfRange(seconds);
    if (range) return Fail(range);
    if (this.taskLifecycle.isActive(task))
      return Ok(this.changed(task, task.repeat, { nextInSeconds: seconds }, now));
    return Ok(
      this.changed(
        task,
        task.repeat,
        task.repeat.paused ? {} : { nextRunAt: this.taskRepeatRounds.later(now, seconds) },
        now,
      ),
    );
  }

  /** The repeat ends; the task stays as it is. */
  stopRepeating(task: Task, now: string): Result<Task, InvalidRepeatFailure> {
    if (!task.repeat) return Fail(new InvalidRepeatFailure(NOT_REPEATING));
    const { repeat: _repeat, ...rest } = task;
    return Ok({ ...rest, updatedAt: now });
  }

  /** The user pauses the repeat, or resumes it: the next run is then one interval away. */
  pauseRepeat(task: Task, paused: boolean, now: string): Result<Task, InvalidRepeatFailure> {
    if (!task.repeat) return Fail(new InvalidRepeatFailure(NOT_REPEATING));
    if (task.repeat.paused === paused) return Ok(task);
    const nextRunAt =
      paused || this.taskLifecycle.isActive(task)
        ? undefined
        : this.taskRepeatRounds.later(now, task.repeat.everySeconds);
    return Ok(
      this.changed(task, task.repeat, { paused, nextInSeconds: undefined, nextRunAt }, now),
    );
  }

  /** A run is due: it repeats, is not paused, its time has come, no turn runs, and the task does not wait for the user's reply. */
  repeatDue(task: Task, now: string): task is Repeating {
    const next = task.repeat?.nextRunAt;
    return (
      !!next &&
      !task.repeat?.paused &&
      Date.parse(next) <= Date.parse(now) &&
      this.between(task) &&
      (task.needsReply ?? []).length === 0
    );
  }

  /**
   * Starts a run: the message to send, "[Scheduled run N] instruction". `early` when the user asked for a run now; a turn must
   * not be running. With what the check returned, the message carries it.
   */
  takeRepeatRun(
    task: Task,
    now: string,
    options: { readonly early?: boolean; readonly checkResult?: string } = {},
  ): Result<{ readonly task: Repeating; readonly message: string }, InvalidRepeatFailure> {
    if (!task.repeat) return Fail(new InvalidRepeatFailure(NOT_REPEATING));
    if (!this.between(task))
      return Fail(
        new InvalidRepeatFailure(`A run starts only between turns; this task is ${task.status}.`),
      );
    if (!options.early && !this.repeatDue(task, now))
      return Fail(new InvalidRepeatFailure('No run is due.'));
    const runs = task.repeat.runs + 1;
    const message = `${RUN_PREFIX}${runs}] ${task.repeat.instruction}`;
    const ran = {
      runs,
      lastRunAt: now,
      nextRunAt: undefined,
      rounds: this.taskRepeatRounds.withRound(task.repeat.rounds, { at: now, outcome: 'worked' }),
      roundTokensFrom: task.tokens ?? 0,
    };
    const { checkResult } = options;
    const trigger = task.repeat.trigger;
    if (checkResult !== undefined && trigger?.kind === 'files') {
      const paths = this.changedPaths(task.repeat.checkLast ?? '', checkResult);
      return Ok({
        task: this.changed(
          task,
          task.repeat,
          { ...ran, checkLast: checkResult, quietRuns: 0 },
          now,
        ),
        message: `${message}\n\nThese files changed since the last look:\n${paths.map((path) => `- ${path}`).join('\n')}`,
      });
    }
    // Before the failing-check trigger's own message: a check the office did not run did not fail.
    if (
      checkResult?.startsWith(CHECK_REFUSED) &&
      (trigger?.kind === 'failingCheck' || (!trigger && task.repeat.check))
    ) {
      const check = trigger ? "The floor's check" : `The check \`${task.repeat.check}\``;
      return Ok({
        task: this.changed(
          task,
          task.repeat,
          { ...ran, checkLast: checkResult, quietRuns: 0 },
          now,
        ),
        message: `${message}\n\n${check} did not run. ${checkResult.slice(CHECK_REFUSED.length)}`,
      });
    }
    if (checkResult !== undefined && trigger?.kind === 'failingCheck') {
      return Ok({
        task: this.changed(
          task,
          task.repeat,
          { ...ran, checkLast: checkResult, quietRuns: 0 },
          now,
        ),
        message: `${message}\n\nThe floor's check fails:\n${checkResult.slice(CHECK_FAILED.length)}`,
      });
    }
    if (checkResult !== undefined && trigger?.kind === 'app') {
      return Ok({
        task: this.changed(
          task,
          task.repeat,
          { ...ran, checkLast: checkResult, quietRuns: 0 },
          now,
        ),
        message: `${message}\n\nThe app's command printed this, which changed since the last round:\n${checkResult}`,
      });
    }
    if (checkResult === undefined || !task.repeat.check)
      return Ok({ task: this.changed(task, task.repeat, ran, now), message });
    const quiet = task.repeat.quietRuns;
    const since =
      quiet === 0
        ? ''
        : ` (${quiet === 1 ? '1 quiet check' : `${quiet} quiet checks`} before this one found nothing new)`;
    return Ok({
      task: this.changed(task, task.repeat, { ...ran, checkLast: checkResult, quietRuns: 0 }, now),
      message: `${message}\n\nThe check \`${task.repeat.check}\` printed this, which changed since the last run${since}:\n${checkResult}`,
    });
  }

  /** Whether an event may start a round now: the task starts on events, is not paused, is between turns and waits for no reply. */
  eventRoundReady(task: Task): boolean {
    return (
      !!task.repeat?.onEvent &&
      !task.repeat.paused &&
      this.between(task) &&
      (task.needsReply ?? []).length === 0
    );
  }

  /** Whether the automation takes events at that moment: it keeps no office hours, or they are open. */
  eventHoursOpen(task: Task, now: string): boolean {
    const hours = task.repeat?.hours;
    return !hours || this.officeClock.hoursOpen(hours, new Date(now));
  }

  /**
   * An event starts a round between the schedule's: "[Event run N] instruction", then the event block. Like a scheduled run it
   * starts only between turns, and not while the repeat is paused. It does not move the next scheduled round.
   */
  takeEventRun(
    task: Task,
    block: string,
    now: string,
  ): Result<{ readonly task: Repeating; readonly message: string }, InvalidRepeatFailure> {
    if (!task.repeat?.onEvent)
      return Fail(new InvalidRepeatFailure('This task does not start on events.'));
    if (task.repeat.paused)
      return Fail(new InvalidRepeatFailure('The repeat is paused: no round starts on events.'));
    if (!this.between(task))
      return Fail(
        new InvalidRepeatFailure(`A run starts only between turns; this task is ${task.status}.`),
      );
    if ((task.needsReply ?? []).length > 0)
      return Fail(
        new InvalidRepeatFailure('The task waits for the user’s reply: no round starts.'),
      );
    const eventRuns = (task.repeat.eventRuns ?? 0) + 1;
    return Ok({
      task: {
        ...this.changed(
          task,
          task.repeat,
          {
            eventRuns,
            lastRunAt: now,
            rounds: this.taskRepeatRounds.withRound(task.repeat.rounds, {
              at: now,
              outcome: 'event',
            }),
            roundTokensFrom: task.tokens ?? 0,
          },
          now,
        ),
        eventRound: true,
      },
      message: `${EVENT_RUN_PREFIX}${eventRuns}] ${task.repeat.instruction}\n\n${block}`,
    });
  }

  /**
   * The check printed what it printed last time: nothing changed, so no run starts, and the next check waits longer (twice as
   * long each time, up to {@link MAX_QUIET_BACKOFF} intervals). `undefined` when something changed, or there is nothing to
   * compare with yet.
   */
  quietRepeatRun(task: Task, result: string, now: string): Repeating | undefined {
    const repeat = task.repeat;
    if (!repeat || !this.isQuiet(repeat, result)) return undefined;
    const quietRuns = repeat.quietRuns + 1;
    const factor = Math.min(MAX_QUIET_BACKOFF, 2 ** quietRuns);
    return this.changed(
      task,
      repeat,
      {
        quietRuns,
        checkLast: result,
        rounds: this.taskRepeatRounds.withRound(repeat.rounds, { at: now, outcome: 'quiet' }),
        nextRunAt: this.taskRepeatRounds.later(
          now,
          Math.min(MAX_REPEAT_SECONDS, repeat.everySeconds * factor),
        ),
      },
      now,
    );
  }

  /**
   * Whether what the office's own look found leaves nothing to do: the same as last time; for files, the first look too
   * (nothing to compare with yet); for a failing check, a check that passes.
   */
  private isQuiet(repeat: TaskRepeat, result: string): boolean {
    const kind = repeat.trigger?.kind;
    if (kind === 'files') return repeat.checkLast === undefined || repeat.checkLast === result;
    if (kind === 'failingCheck') return result === CHECK_PASSED || repeat.checkLast === result;
    if (kind === 'app') return repeat.checkLast === result;
    return !!repeat.check && repeat.checkLast === result;
  }

  /** The paths whose line differs between two listings of "path<TAB>stamp" lines, at most 20. */
  changedPaths(before: string, after: string): string[] {
    const lines = (text: string) => new Set(text.split('\n').filter(Boolean));
    const was = lines(before);
    const now = lines(after);
    const pathOf = (line: string) => line.split('\t', 1)[0]!;
    const differing = [
      ...[...now].filter((line) => !was.has(line)),
      ...[...was].filter((line) => !now.has(line)),
    ];
    return [...new Set(differing.map(pathOf))].sort().slice(0, 20);
  }

  /**
   * The office slept past one or more rounds: each is noted as missed (up to {@link MAX_MISSED_ROUNDS}), and the round that
   * is due now catches up for them once. The task as it was when none was missed.
   */
  noteMissedRounds(task: Task, now: string): Task {
    const repeat = task.repeat;
    if (!repeat?.nextRunAt) return task;
    const late = Date.parse(now) - Date.parse(repeat.nextRunAt);
    const missed = Math.min(MAX_MISSED_ROUNDS, Math.floor(late / (repeat.everySeconds * 1000)));
    if (missed < 1) return task;
    let rounds = repeat.rounds;
    for (let index = 0; index < missed; index += 1) {
      rounds = this.taskRepeatRounds.withRound(rounds, {
        at: this.taskRepeatRounds.later(repeat.nextRunAt, index * repeat.everySeconds),
        outcome: 'missed',
      });
    }
    return this.changed(task, repeat, { rounds }, now);
  }

  /** A round came due outside the repeat's office hours: it waits for them to open. Left out when they are open. */
  waitForHours(task: Task, now: string): Repeating | undefined {
    const repeat = task.repeat;
    if (!repeat?.hours || this.officeClock.hoursOpen(repeat.hours, new Date(now))) return undefined;
    return this.changed(
      task,
      repeat,
      { nextRunAt: this.officeClock.nextOpening(repeat.hours, new Date(now)).toISOString() },
      now,
    );
  }

  /** The automation stops starting on events and keeps its schedule, as when its source is removed. */
  dropEventTrigger(task: Task, now: string): Task {
    return task.repeat ? this.changed(task, task.repeat, { onEvent: undefined }, now) : task;
  }

  /** A run could not start: the next one is one interval away. */
  repeatLater(task: Task, now: string): Task {
    if (!task.repeat || task.repeat.paused || this.taskLifecycle.isActive(task)) return task;
    return this.changed(
      task,
      task.repeat,
      { nextRunAt: this.taskRepeatRounds.later(now, task.repeat.everySeconds) },
      now,
    );
  }

  /** At start: a repeat that had no next run (its turn was cut off when the office closed) runs again soon. */
  resumeRepeat(task: Task, now: string): Task {
    const repeat = task.repeat;
    if (
      !repeat ||
      repeat.paused ||
      repeat.nextRunAt ||
      this.taskLifecycle.isActive(task) ||
      !this.taskLifecycle.isOpen(task)
    )
      return task;
    return this.changed(
      task,
      repeat,
      { nextRunAt: this.taskRepeatRounds.later(now, RESUME_DELAY_SECONDS) },
      now,
    );
  }

  /** How the repeat stands, for the agent: how often, what each run does, the next run and how many ran. */
  describeRepeat(task: Task, now: string): string {
    const repeat = task.repeat;
    if (!repeat) return 'This task does not repeat.';
    const lines = [
      `This task repeats every ${this.waitText(repeat.everySeconds)}: "${repeat.instruction}".`,
    ];
    if (repeat.check) lines.push(`Before each run the office runs the check \`${repeat.check}\`.`);
    if (repeat.trigger?.kind === 'files') {
      lines.push(`A run starts only when files under ${repeat.trigger.paths.join(', ')} changed.`);
    }
    if (repeat.trigger?.kind === 'failingCheck')
      lines.push('A run starts only when one of the floor’s checks fails.');
    if (repeat.trigger?.kind === 'app') {
      lines.push(
        'Before each run the office runs an app’s command; a run starts only when what it prints changed.',
      );
    }
    if (repeat.onEvent) {
      const count = repeat.onEvent.conditions?.length ?? 0;
      const conditions =
        count > 0 ? `, one whose data meets all ${count} condition${count === 1 ? '' : 's'}` : '';
      const held = repeat.hours
        ? ' Events that arrive outside the office hours are held, and one round takes them when the hours open.'
        : '';
      lines.push(
        `A round also starts when a matching event arrives${conditions}; every round runs in careful mode.${held}`,
      );
    }
    if (repeat.hours) {
      const days = repeat.hours.days.map((day) => DAY_NAMES[day]).join(', ');
      lines.push(
        `Runs keep office hours: ${days}, ${this.officeClock.clockText(repeat.hours.from)} to ${this.officeClock.clockText(repeat.hours.to)}.`,
      );
    }
    if (repeat.paused) lines.push('The user paused it: no run starts until they resume it.');
    else if (repeat.nextRunAt) {
      const seconds = Math.max(
        0,
        Math.round((Date.parse(repeat.nextRunAt) - Date.parse(now)) / 1000),
      );
      lines.push(`The next run is in ${this.waitText(seconds)}.`);
    } else {
      const wait = repeat.nextInSeconds ?? repeat.everySeconds;
      lines.push(`The next run is ${this.waitText(wait)} after this turn ends.`);
    }
    lines.push(`${repeat.runs === 1 ? '1 run has' : `${repeat.runs} runs have`} started so far.`);
    return lines.join(' ');
  }

  /** "45 seconds", "10 minutes", "1 hour 30 minutes", "1 day". */
  waitText(seconds: number): string {
    if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const parts = [
      days ? `${days} day${days === 1 ? '' : 's'}` : '',
      hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '',
      minutes ? `${minutes} minute${minutes === 1 ? '' : 's'}` : '',
    ];
    return parts.filter(Boolean).join(' ');
  }
}
