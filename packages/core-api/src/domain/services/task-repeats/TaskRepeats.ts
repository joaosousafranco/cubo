import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  CHECK_FAILED,
  CHECK_PASSED,
  CHECK_REFUSED,
  Repeat,
  type RepeatInput,
} from '../../models/Repeat';
import { RepeatSkippedFailure } from '../../models/RepeatSkippedFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CheckCommands } from '../../ports/CheckCommands';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileStamps } from '../../ports/FileStamps';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsService } from '../apps-service/AppsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TasksService } from '../tasks-service/TasksService';

/** How often the office looks for runs that are due. */
export const REPEAT_TICK_MS = 2000;
/** The longest a check may take before the run starts as without one. */
export const CHECK_TIMEOUT_MS = 30_000;

/** Who asks: the user, from the paired console, or an agent, with its tools or the office's commands. */
export type Asker = 'user' | 'agent';

/** Why an agent may not end an automation that starts on events. */
export const EVENT_AUTOMATION_HELD =
  'This automation starts on events, so only the user can stop, pause or remove it, from the console.';

/** Why an agent may not close a floor that holds an automation that starts on events. */
export const EVENT_FLOOR_HELD =
  'This floor holds an automation that starts on events, so only the user can close it, from the console.';

type Changed = Result<Task, TaskNotFoundFailure | InvalidRepeatFailure>;

/**
 * Tasks that repeat themselves, as their person decides with the schedule tools; the user can pause them, run one now or end
 * the repeat. Every few seconds the office sends each run that is due as a message "[Scheduled run N] …". A repeat with a
 * check runs the check first, without the model, and skips the run when it printed the same as last time.
 */
@Injectable()
export class TaskRepeats {
  private readonly running = new Set<string>();
  private ticking = false;

  constructor(
    private readonly journal: TaskJournal,
    /** Where a run's message goes: to the task's person, as any message of the user's. */
    @Inject(forwardRef(() => TasksService)) private readonly sender: TasksService,
    private readonly checks: CheckCommands,
    private readonly floors: FloorsRepository,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    /** What the office looks at before a round, without a model: files' stamps, the floor's checks, and the apps. */
    private readonly stamps: FileStamps,
    private readonly rules: RulesService,
    /** The apps whose commands an automation's round may run. */
    private readonly apps: AppsService,
    private readonly repeat: Repeat,
    private readonly taskLifecycle: TaskLifecycle,
  ) {}

  /** The person decided to repeat their task, or the user made it an automation. The user hears of it. */
  schedule(taskId: string, input: RepeatInput): Changed {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const gone = this.checkGone(input, task.floorId);
    if (gone) return Fail(gone);
    // The person's schedule tools have no event trigger to give or take: the one the user set stays as it is, and with it the
    // office hours that hold its events, which they cannot clear or widen.
    const onEvent = input.onEvent ?? task.repeat?.onEvent;
    const hours = task.repeat?.onEvent ? task.repeat.hours : input.hours;
    const [scheduled, invalid] = this.repeat.scheduleRepeat(
      task,
      { ...input, ...(onEvent ? { onEvent } : {}), hours },
      this.clock.now(),
    );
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
    const [, invalid] = this.repeat.readRepeatInput(input);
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
    const [scheduled, invalid] = this.repeat.scheduleRepeat(task, input, now);
    if (invalid) return Fail(invalid);
    const [kept] = task.repeat.paused ? this.repeat.pauseRepeat(scheduled, true, now) : [scheduled];
    return Ok(this.journal.save(kept!));
  }

  nextIn(taskId: string, seconds: number): Changed {
    return this.change(taskId, (task, now) => this.repeat.repeatNextIn(task, seconds, now));
  }

  /**
   * The repeat ends, by the person's decision or the user's; the task stays as it is. An automation that starts on events
   * is ended by the user alone.
   */
  stop(taskId: string, asker: Asker): Changed {
    const [, held] = this.mayEnd(taskId, asker);
    if (held) return Fail(held);
    return this.change(taskId, (task, now) => this.repeat.stopRepeating(task, now));
  }

  /** Pauses or resumes; an agent may resume an automation that starts on events, never pause it. */
  pause(taskId: string, paused: boolean, asker: Asker): Changed {
    const [, held] = paused ? this.mayEnd(taskId, asker) : Ok(undefined);
    if (held) return Fail(held);
    return this.change(taskId, (task, now) => this.repeat.pauseRepeat(task, paused, now));
  }

  /**
   * Whether the asker may end the automation, by stopping, pausing or closing its task: an agent may not when it starts on
   * events, so what an event put in its conversation cannot switch off the careful mode that holds it.
   */
  mayEnd(taskId: string, asker: Asker): Result<void, InvalidRepeatFailure> {
    const held = asker === 'agent' && !!this.journal.get(taskId)?.repeat?.onEvent;
    return held ? Fail(new InvalidRepeatFailure(EVENT_AUTOMATION_HELD)) : Ok(undefined);
  }

  /** Whether the asker may close the floor: an agent may not while one of its tasks starts on events, as closing removes it. */
  mayCloseFloor(floorId: string, asker: Asker): Result<void, InvalidRepeatFailure> {
    const held =
      asker === 'agent' &&
      this.journal.all().some((task) => task.floorId === floorId && !!task.repeat?.onEvent);
    return held ? Fail(new InvalidRepeatFailure(EVENT_FLOOR_HELD)) : Ok(undefined);
  }

  status(taskId: string): Result<string, TaskNotFoundFailure> {
    const task = this.journal.get(taskId);
    return task
      ? Ok(this.repeat.describeRepeat(task, this.clock.now()))
      : Fail(new TaskNotFoundFailure(taskId));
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
      const due = this.journal
        .all()
        .filter((task) => this.taskLifecycle.isOpen(task) && this.repeat.repeatDue(task, now));
      const started = await Promise.all(due.map(async (task) => !(await this.run(task, false))[1]));
      return started.filter(Boolean).length;
    } finally {
      this.ticking = false;
    }
  }

  /**
   * An event starts a round, with its block already built: "[Event run N] instruction" and the block. It does not move the
   * schedule, and only one round of an automation runs at a time.
   */
  async runEvent(taskId: string, block: string): Promise<Result<void, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (this.running.has(taskId)) return Fail(new RepeatSkippedFailure(taskId, 'busy'));
    this.running.add(taskId);
    try {
      const [run, refused] = this.repeat.takeEventRun(task, block, this.clock.now());
      if (refused) return Fail(refused);
      this.journal.save(run.task);
      return await this.sender.send(taskId, run.message);
    } finally {
      this.running.delete(taskId);
    }
  }

  /** A source is gone: each automation that started on its events keeps its schedule and loses that trigger, and the user hears of it. */
  removeEventTrigger(sourceId: string, sourceName: string): void {
    const now = this.clock.now();
    for (const task of this.journal.all()) {
      if (task.repeat?.onEvent?.sourceId !== sourceId) continue;
      this.journal.save(this.repeat.dropEventTrigger(task, now));
      this.events.publish({
        type: 'notice',
        notice: {
          kind: 'eventTriggerRemoved',
          taskId: task.id,
          title: task.title,
          ...(task.staffId ? { staffId: task.staffId } : {}),
          sourceName,
        },
      });
    }
  }

  /** At start: repeats whose run was cut off when the office closed run again soon; the others keep their next run. */
  resume(): void {
    const now = this.clock.now();
    for (const task of this.journal.all()) {
      const resumed = this.repeat.resumeRepeat(task, now);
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
        const late = this.repeat.noteMissedRounds(task, this.clock.now());
        const waiting = this.repeat.waitForHours(late, this.clock.now());
        if (waiting) {
          this.journal.save(waiting);
          return Fail(new RepeatSkippedFailure(task.id, 'closed'));
        }
        if (late !== task) this.journal.save(late);
      }
      const [checked, quiet] = early ? [{ task }] : await this.check(task);
      if (quiet) return Fail(quiet);
      const [run, refused] = this.repeat.takeRepeatRun(checked.task, this.clock.now(), {
        early,
        ...(checked.result !== undefined ? { checkResult: checked.result } : {}),
      });
      if (refused) return Fail(refused);
      this.journal.save(run.task);
      const [, failure] = await this.sender.send(task.id, run.message);
      if (!failure) return Ok(undefined);
      const latest = this.journal.get(task.id);
      if (latest) this.journal.save(this.repeat.repeatLater(latest, this.clock.now()));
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
  ): Promise<
    Result<
      { readonly task: Task; readonly result?: string },
      RepeatSkippedFailure | TaskNotFoundFailure
    >
  > {
    const [floor] = await this.floors.get(task.floorId);
    // Files are the floor's own folder ("Paths in the floor's folder"); the checks run where the task works.
    const cwd =
      task.repeat?.trigger?.kind === 'files'
        ? floor?.path
        : (this.taskLifecycle.ownFolder(task) ?? floor?.path);
    const result = cwd ? await this.look(task, cwd) : undefined;
    // The task may have changed while the check ran: a turn may have started, the user may have paused it.
    const latest = this.journal.get(task.id);
    if (!latest) return Fail(new TaskNotFoundFailure(task.id));
    if (result === undefined) return Ok({ task: latest });
    const quiet = this.repeat.quietRepeatRun(latest, result, this.clock.now());
    if (!quiet) return Ok({ task: latest, result });
    this.journal.save(quiet);
    return Fail(new RepeatSkippedFailure(task.id, 'quiet'));
  }

  /**
   * What the office's own look before a round finds, by what starts the round: the files' stamps, whether the floor's
   * check passes, or what the repeat's check printed, or why it may not start. Nothing when there is nothing to look at,
   * or the check could not run.
   */
  private async look(task: Task, cwd: string): Promise<string | undefined> {
    const trigger = task.repeat?.trigger;
    if (trigger?.kind === 'files') return this.stamps.stamps(cwd, trigger.paths);
    if (trigger?.kind === 'app') {
      const [printed] = await this.apps.step(
        trigger.appId,
        trigger.command,
        task.floorId,
        undefined,
        task.agentTypeId,
      );
      return printed;
    }
    if (trigger?.kind === 'failingCheck') {
      // A rule switched off, or another floor's or agent type's, is not this task's check.
      const rule = this.rules
        .forPlace(task)
        .find((each) => each.id === trigger.ruleId && each.kind === 'check');
      if (!rule) return undefined;
      const refused = this.refusedCheck(task, rule.text);
      if (refused) return refused;
      const [, failed] = await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS);
      return failed ? `${CHECK_FAILED}${failed.message}` : CHECK_PASSED;
    }
    const command = task.repeat?.check;
    if (!command) return undefined;
    const refused = this.refusedCheck(task, command);
    if (refused) return refused;
    const [printed] = await this.checks.run(command, cwd, CHECK_TIMEOUT_MS);
    // A leading NUL marks a refusal (`CHECK_REFUSED`), which what a check prints may not pass for.
    return printed?.replace(/^\0+/, '');
  }

  /**
   * Why a check's command may not start now, if it may not: it names the office's own address, or a limit stops it,
   * read at every run as the limits are now. What a refusal says is kept as what the check printed, so the task is told once and the checks slow down.
   */
  private refusedCheck(task: Task, command: string): string | undefined {
    const refusal = this.rules.lineRefusal(task, command);
    return refusal ? `${CHECK_REFUSED}${refusal.explanation}` : undefined;
  }

  /** A failing-check trigger whose check is no longer among the floor's rules. */
  private checkGone(input: RepeatInput, floorId?: string): InvalidRepeatFailure | undefined {
    const trigger = input.trigger;
    if (
      trigger?.kind === 'app' &&
      !this.apps.steppable(trigger.appId.trim(), trigger.command.trim(), floorId)
    ) {
      return new InvalidRepeatFailure('That app command may not run in automations.');
    }
    return trigger?.kind === 'failingCheck' && !this.checkRule(trigger.ruleId)
      ? new InvalidRepeatFailure('That check is not one of the floor’s rules any more.')
      : undefined;
  }

  private checkRule(ruleId: string) {
    return this.rules.list().find((rule) => rule.id === ruleId && rule.kind === 'check');
  }
}
