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

/** How a round went: quiet (only the office's check ran, no tokens), it did work, or it was missed while the office slept. */
export const ROUND_OUTCOMES = ['quiet', 'worked', 'missed'] as const;

export type RoundOutcome = (typeof ROUND_OUTCOMES)[number];

export type AutomationRound = {
  readonly at: string;
  readonly outcome: RoundOutcome;
  /** The tokens the round's turn used, once it ended. */
  readonly tokens?: number;
};

/** The rounds an automation keeps, newest last. */
export const MAX_ROUNDS = 30;

const DAY_MINUTES = 24 * 60;

const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** Whether the hours are open at that moment, in the computer's own time. */
export function hoursOpen(hours: OfficeHours, at: Date): boolean {
  const minutes = minutesOf(at);
  return hours.days.includes(at.getDay()) && minutes >= hours.from && minutes < hours.to;
}

/**
 * When the hours next open from that moment: that moment itself while they are open, else their next start in the coming
 * week; hours without a day put it a week away.
 */
export function nextOpening(hours: OfficeHours, at: Date): Date {
  if (hoursOpen(hours, at)) return at;
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const day = new Date(at.getFullYear(), at.getMonth(), at.getDate() + ahead, 0, hours.from);
    if (hours.days.includes(day.getDay()) && day.getTime() > at.getTime()) return day;
  }
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7, at.getHours(), at.getMinutes());
}

/** "09:30" for 570 minutes. */
export function clockText(minutes: number): string {
  const bounded = Math.max(0, Math.min(DAY_MINUTES, minutes));
  return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(bounded % 60).padStart(2, '0')}`;
}
