/**
 * What starts an automation's round: its schedule alone, files under some paths that changed, (on a git floor) a check
 * from the floor's rules that fails, or an app's command that printed something new.
 */
export const TRIGGER_KINDS = ['schedule', 'files', 'failingCheck', 'app'] as const;

export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export type AutomationTrigger =
  | { readonly kind: 'schedule' }
  | { readonly kind: 'files'; readonly paths: readonly string[] }
  | { readonly kind: 'failingCheck'; readonly ruleId: string }
  | { readonly kind: 'app'; readonly appId: string; readonly command: string };

/** The most paths a file trigger watches. */
export const MAX_TRIGGER_PATHS = 10;

/** The hours an automation may run in, in the office computer's own time: days of the week (0 is Sunday) and minutes. */
export type OfficeHours = {
  readonly days: readonly number[];
  /** Minutes after midnight the hours start. */
  readonly from: number;
  /** Minutes after midnight the hours end; later than `from`. */
  readonly to: number;
};

/**
 * How a round went: quiet (only the office's check ran, no tokens), it did work, it was missed while the office slept, or
 * an event started it.
 */
export const ROUND_OUTCOMES = ['quiet', 'worked', 'missed', 'event'] as const;

export type RoundOutcome = (typeof ROUND_OUTCOMES)[number];

export type AutomationRound = {
  readonly at: string;
  readonly outcome: RoundOutcome;
  /** The tokens the round's turn used, once it ended. */
  readonly tokens?: number;
};

/** The rounds an automation keeps, newest last. */
export const MAX_ROUNDS = 30;
