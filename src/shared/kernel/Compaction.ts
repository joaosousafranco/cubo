import type { Usage } from './AgentActivity';

/** A slash command a harness offers in a session, as it advertises it over ACP. */
export type SessionCommand = { readonly name: string; readonly description?: string };

/** How a harness compacts: with the command it advertises, with one the user names, or not at all. */
export type HarnessCompaction =
  | { readonly mode: 'auto' }
  | { readonly mode: 'command'; readonly command: string }
  | { readonly mode: 'off' };

/** A context size, in tokens, at which the office compacts a session, and whether it does. */
export type CompactionLimit = { readonly enabled: boolean; readonly tokens: number };

/** When the office compacts: before a prompt, and during a turn at a moment no tool runs. */
export type CompactionSettings = { readonly betweenTurns: CompactionLimit; readonly midTurn: CompactionLimit };

export const DEFAULT_COMPACTION: CompactionSettings = {
  betweenTurns: { enabled: true, tokens: 150_000 },
  midTurn: { enabled: true, tokens: 200_000 },
};

export const MIN_COMPACTION_TOKENS = 10_000;

/** How many compactions a task, chat or workshop keeps in its history. */
export const MAX_COMPACTIONS_KEPT = 20;

export type CompactionReason = 'between-turns' | 'mid-turn';

/** A compaction the office ran: the context before and, when the harness said, after. */
export type CompactionRecord = {
  readonly at: string;
  readonly reason: CompactionReason;
  readonly before: number;
  readonly after?: number;
  readonly failed?: true;
};

/** The names a harness's compact command goes by. */
const COMPACT_ALIASES = ['compact', 'compress'];

/** No limit may take more than this share of the model's window, so a smaller window still compacts in time. */
const WINDOW_SHARE = 0.8;

/** The size at which a limit applies to a window of `size` tokens; none when the limit is off. */
export function effectiveLimit(limit: CompactionLimit, size: number): number | undefined {
  if (!limit.enabled) return undefined;
  return size > 0 ? Math.min(limit.tokens, Math.floor(size * WINDOW_SHARE)) : limit.tokens;
}

const bare = (name: string) => name.trim().replace(/^\//, '');

/** The compact command among the ones a harness advertises, as it names it. */
export function detectCompactCommand(advertised: readonly SessionCommand[]): string | undefined {
  const found = advertised.find((command) => COMPACT_ALIASES.includes(bare(command.name).toLowerCase()));
  return found ? bare(found.name) : undefined;
}

/** The command the office sends to compact, from the harness's setting and what it advertises. */
export function compactCommandFor(
  setting: HarnessCompaction | undefined,
  advertised: readonly SessionCommand[],
): string | undefined {
  switch (setting?.mode) {
    case 'off':
      return undefined;
    case 'command':
      return bare(setting.command);
    default:
      return detectCompactCommand(advertised);
  }
}

/** How full a context is, as a whole percentage; none when the harness gave no window. */
export function contextFill(usage: Usage | undefined): number | undefined {
  if (!usage || usage.size <= 0) return undefined;
  return Math.min(100, Math.round((usage.used / usage.size) * 100));
}

export type FillTone = 'normal' | 'warning' | 'danger';

/** How close a context is to compaction: at the between-turns limit a warning, at the mid-turn one a danger. */
export function fillTone(usage: Usage, settings: CompactionSettings): FillTone {
  const reached = (limit: CompactionLimit) => {
    const at = effectiveLimit(limit, usage.size);
    return at !== undefined && usage.used >= at;
  };
  if (reached(settings.midTurn)) return 'danger';
  return reached(settings.betweenTurns) ? 'warning' : 'normal';
}

/** A history with one more compaction, newest last, keeping only the newest. */
export function keepCompaction(
  history: readonly CompactionRecord[] | undefined,
  record: CompactionRecord,
): readonly CompactionRecord[] {
  return [...(history ?? []), record].slice(-MAX_COMPACTIONS_KEPT);
}
