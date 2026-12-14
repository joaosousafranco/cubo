import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Floor } from '../../models/floor/Floor';
import { InvalidRepeatFailure } from '../../models/task/failures/InvalidRepeatFailure';
import { RepeatSkippedFailure } from '../../models/task/failures/RepeatSkippedFailure';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import {
  CHECK_FAILED,
  CHECK_PASSED,
  describeRepeat,
  noteMissedRounds,
  pauseRepeat,
  quietRepeatRun,
  type RepeatInput,
  readRepeatInput,
  repeatDue,
  repeatLater,
  repeatNextIn,
  resumeRepeat,
  scheduleRepeat,
  stopRepeating,
  takeRepeatRun,
  waitForHours,
} from '../../models/task/Repeat';
import { isOpen, ownFolder, type Task } from '../../models/task/Task';
import type { CheckCommands } from '../../ports/CheckCommands';
import type { FileStamps } from '../../ports/FileStamps';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';
import type { AppsService } from '../apps/AppsService';
import type { RulesService } from '../rules/RulesService';
import type { TaskJournal } from '../tasks/TaskJournal';

/** How often the office looks for runs that are due. */
export const REPEAT_TICK_MS = 2000;
/** The longest a check may take before the run starts as without one. */
export const CHECK_TIMEOUT_MS = 30_000;

/** Where a run's message goes: to the task's person, as any message of the user's. */
export type RunSender = { send(taskId: string, text: string): Promise<Result<void, Failure>> };

type Changed = Result<Task, TaskNotFoundFailure | InvalidRepeatFailure>;

/** What the office looks at before a round, without a model: files' stamps, and the floor's checks. */
export type RoundLooks = {
  readonly stamps: FileStamps;
  readonly rules: Pick<RulesService, 'list'>;
  /** The apps whose commands an automation's round may run. */
  readonly apps?: Pick<AppsService, 'step' | 'steppable'>;
};

/**
 * Tasks that repeat themselves, as their person decides with the schedule tools; the user can pause them, run one now or end
 * the repeat. Every few seconds the office sends each run that is due as a message "[Scheduled run N] …". A repeat with a
 * check runs the check first, without the model, and skips the run when it printed the same as last time.
 */
export class TaskRepeats {
  private readonly running = new Set<string>();
  private ticking = false;

  constructor(
    private readonly journal: Pick<TaskJournal, 'get' | 'all' | 'save'>,
    private readonly sender: RunSender,
    private readonly checks: CheckCommands,
    private readonly floors: Repository<Floor>,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly looks: RoundLooks,
  ) {}

  /** The person decided to repeat their task, or the user made it an automation. The user hears of it. */
  schedule(taskId: string, input: RepeatInput): Changed {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const gone = this.checkGone(input, task.floorId);
    if (gone) return Fail(gone);
    const [scheduled, invalid] = scheduleRepeat(task, input, this.clock.now());
    if (invalid) return Fail(invalid);
    this.journal.save(scheduled);
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'repeating',
        taskId: task.id,
        title: task.title,
        ...(task.staffId ? { staffId: task.staffId } : {}),
        everySeconds: scheduled.repeat.everySeconds,
        instruction: scheduled.repeat.instruction,
      },
    });
    return Ok(scheduled);
  }

  /** Whether an automation can be kept as given, before its task starts: what it does, how often, its trigger and hours. */
  validate(input: RepeatInput): Result<void, InvalidRepeatFailure> {
    const [, invalid] = readRepeatInput(input);
    const failure = invalid ?? this.checkGone(input);
    return failure ? Fail(failure) : Ok(undefined);
  }

  /** The user changed an automation: what it does, how often, what starts it and its hours. A paused one stays paused. */
  edit(taskId: string, input: RepeatInput): Changed {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (!task.repeat) return Fail(new InvalidRepeatFailure('This task does not repeat.'));
    const gone = this.checkGone(input, task.floorId);
    if (gone) return Fail(gone);
    const now = this.clock.now();
    const [scheduled, invalid] = scheduleRepeat(task, input, now);
    if (invalid) return Fail(invalid);
    const [kept] = task.repeat.paused ? pauseRepeat(scheduled, true, now) : [scheduled];
    return Ok(this.journal.save(kept!));
  }

  nextIn(taskId: string, seconds: number): Changed {
    return this.change(taskId, (task, now) => repeatNextIn(task, seconds, now));
  }

  /** The repeat ends, by the person's decision or the user's; the task stays as it is. */
  stop(taskId: string): Changed {
    return this.change(taskId, (task, now) => stopRepeating(task, now));
  }

  pause(taskId: string, paused: boolean): Changed {
    return this.change(taskId, (task, now) => pauseRepeat(task, paused, now));
  }

  status(taskId: string): Result<string, TaskNotFoundFailure> {
    const task = this.journal.get(taskId);
    return task ? Ok(describeRepeat(task, this.clock.now())) : Fail(new TaskNotFoundFailure(taskId));
  }

  /** The user starts the next run now, between turns, without its check. */
  async runNow(taskId: string): Promise<Result<void, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    return this.run(task, true);
  }

  /** Starts each run that is due; how many started. A tick that comes while the last one works waits for the next. */
  async runDue(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      const now = this.clock.now();
      const due = this.journal.all().filter((task) => isOpen(task) && repeatDue(task, now));
      const started = await Promise.all(due.map(async (task) => !(await this.run(task, false))[1]));
      return started.filter(Boolean).length;
    } finally {
      this.ticking = false;
    }
  }

  /** At start: repeats whose run was cut off when the office closed run again soon; the others keep their next run. */
  resume(): void {
    const now = this.clock.now();
    for (const task of this.journal.all()) {
      const resumed = resumeRepeat(task, now);
      if (resumed !== task) this.journal.save(resumed);
    }
  }

  private change(taskId: string, change: (task: Task, now: string) => Changed): Changed {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const [changed, failure] = change(task, this.clock.now());
    if (failure) return Fail(failure);
    return Ok(changed === task ? task : this.journal.save(changed));
  }

  private async run(task: Task, early: boolean): Promise<Result<void, Failure>> {
    if (this.running.has(task.id)) return Fail(new RepeatSkippedFailure(task.id, 'busy'));
    this.running.add(task.id);
    try {
      if (!early) {
        const late = noteMissedRounds(task, this.clock.now());
        const waiting = waitForHours(late, this.clock.now());
        if (waiting) {
          this.journal.save(waiting);
          return Fail(new RepeatSkippedFailure(task.id, 'closed'));
        }
        if (late !== task) this.journal.save(late);
      }
      const [checked, quiet] = early ? [{ task }] : await this.check(task);
      if (quiet) return Fail(quiet);
      const [run, refused] = takeRepeatRun(checked.task, this.clock.now(), {
        early,
        ...(checked.result !== undefined ? { checkResult: checked.result } : {}),
      });
      if (refused) return Fail(refused);
      this.journal.save(run.task);
      const [, failure] = await this.sender.send(task.id, run.message);
      if (!failure) return Ok(undefined);
      const latest = this.journal.get(task.id);
      if (latest) this.journal.save(repeatLater(latest, this.clock.now()));
      return Fail(failure);
    } finally {
      this.running.delete(task.id);
    }
  }

  /**
   * Runs the repeat's check, when it has one. The same output as last time skips the run; a check that cannot run leaves the
   * run to the person, as without one.
   */
  private async check(
    task: Task,
  ): Promise<Result<{ readonly task: Task; readonly result?: string }, RepeatSkippedFailure | TaskNotFoundFailure>> {
    const [floor] = await this.floors.get(task.floorId);
    const cwd = ownFolder(task) ?? floor?.path;
    const result = cwd ? await this.look(task, cwd) : undefined;
    // The task may have changed while the check ran: a turn may have started, the user may have paused it.
    const latest = this.journal.get(task.id);
    if (!latest) return Fail(new TaskNotFoundFailure(task.id));
    if (result === undefined) return Ok({ task: latest });
    const quiet = quietRepeatRun(latest, result, this.clock.now());
    if (!quiet) return Ok({ task: latest, result });
    this.journal.save(quiet);
    return Fail(new RepeatSkippedFailure(task.id, 'quiet'));
  }

  /**
   * What the office's own look before a round finds, by what starts the round: the files' stamps, whether the floor's
   * check passes, or what the repeat's check printed. Nothing when there is nothing to look at, or the check could not run.
   */
  private async look(task: Task, cwd: string): Promise<string | undefined> {
    const trigger = task.repeat?.trigger;
    if (trigger?.kind === 'files') return this.looks.stamps.stamps(cwd, trigger.paths);
    if (trigger?.kind === 'app') {
      const [printed] = (await this.looks.apps?.step(trigger.appId, trigger.command, task.floorId)) ?? [];
      return printed;
    }
    if (trigger?.kind === 'failingCheck') {
      const rule = this.checkRule(trigger.ruleId);
      if (!rule) return undefined;
      const [, failed] = await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS);
      return failed ? `${CHECK_FAILED}${failed.message}` : CHECK_PASSED;
    }
    const command = task.repeat?.check;
    if (!command) return undefined;
    const [printed] = await this.checks.run(command, cwd, CHECK_TIMEOUT_MS);
    return printed;
  }

  /** A failing-check trigger whose check is no longer among the floor's rules. */
  private checkGone(input: RepeatInput, floorId?: string): InvalidRepeatFailure | undefined {
    const trigger = input.trigger;
    if (trigger?.kind === 'app' && !this.looks.apps?.steppable(trigger.appId.trim(), trigger.command.trim(), floorId)) {
      return new InvalidRepeatFailure('That app command may not run in automations.');
    }
    return trigger?.kind === 'failingCheck' && !this.checkRule(trigger.ruleId)
      ? new InvalidRepeatFailure('That check is not one of the floor’s rules any more.')
      : undefined;
  }

  private checkRule(ruleId: string) {
    return this.looks.rules.list().find((rule) => rule.id === ruleId && rule.kind === 'check');
  }
}
