import type {
  AutomationRound,
  AutomationTrigger,
  OfficeHours,
} from '@cubo/contract/kernel/Automations';
import type { EventTrigger } from '@cubo/contract/kernel/EventSources';

/**
 * A task that repeats itself, as its person decided with the schedule tool: from the end of each turn, after `everySeconds`,
 * the office sends `instruction` back to it as a new message. The user can pause it, run it now or end it.
 */
export type TaskRepeat = {
  readonly instruction: string;
  readonly everySeconds: number;
  readonly paused: boolean;
  /** How many runs have started. */
  readonly runs: number;
  /** When the next run is due; left out while a turn runs, while paused, or after a run was cut off. */
  readonly nextRunAt?: string;
  /** The next run only, this long after the turn under way ends. */
  readonly nextInSeconds?: number;
  readonly lastRunAt?: string;
  /** A shell command the office runs before each due run, without the model: same output as last time, no run. */
  readonly check?: string;
  readonly checkLast?: string;
  /** Checks in a row that found nothing new. */
  readonly quietRuns: number;
  /** What starts a round besides the schedule; left out, the schedule alone (with its check, if it has one). */
  readonly trigger?: AutomationTrigger;
  /**
   * Events that start a round, between the schedule's rounds. While it is set, every round of the automation, its sub-tasks'
   * included, runs in careful mode: the task's own mode is never changed, the permission policy reads this.
   */
  readonly onEvent?: EventTrigger;
  /** How many rounds events started. */
  readonly eventRuns?: number;
  /** When rounds may run; a round due outside them waits for them to open. */
  readonly hours?: OfficeHours;
  /** How the last rounds went, newest last. */
  readonly rounds?: readonly AutomationRound[];
  /** The task's tokens when the round under way started, to count the round's own when its turn ends. */
  readonly roundTokensFrom?: number;
};
