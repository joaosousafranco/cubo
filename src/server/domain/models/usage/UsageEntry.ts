import type { UsageSource } from '#shared/contract/Usage';
import type { CompactionRecord } from '#shared/kernel/Compaction';
import type { TurnTokens } from '#shared/kernel/Tokens';

/** What used the tokens: a task, or a chat held without one. */
export type UsageSubject = {
  readonly kind: UsageSource;
  readonly id: string;
  readonly title: string;
  readonly agentTypeId?: string;
  readonly staffId?: string;
};

/** One subject's tokens on one day; turns add to it. */
export type UsageEntry = {
  /** The local day, as YYYY-MM-DD. */
  readonly day: string;
  readonly floorId: string;
  readonly subject: UsageSubject;
  readonly turns: number;
  readonly input: number;
  readonly output: number;
  readonly cachedRead: number;
  readonly cachedWrite: number;
  readonly total: number;
  readonly resent: number;
  /** The office's compactions of the subject's context that day. */
  readonly compactions?: number;
  /** The context those compactions freed, where the size after was known. */
  readonly freed?: number;
};

/** A turn to add to the ledger. `warm` tells a conversation's later turns, whose fresh input a warm cache would read. */
export type UsageTurn = {
  readonly at: string;
  readonly floorId: string;
  readonly subject: UsageSubject;
  readonly tokens: TurnTokens;
  readonly warm: boolean;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** The local day of a moment, as YYYY-MM-DD. */
export function localDay(at: string): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const entryKey = (day: string, subject: Pick<UsageSubject, 'kind' | 'id'>) =>
  `${day}|${subject.kind}|${subject.id}`;

/** A compaction the office ran, to add to the ledger. */
export type UsageCompaction = {
  readonly at: string;
  readonly floorId: string;
  readonly subject: UsageSubject;
  readonly record: CompactionRecord;
};

/** The day's entry with one more compaction; a day with no turn yet starts at no tokens. */
export function addCompaction(entry: UsageEntry | undefined, compaction: UsageCompaction): UsageEntry {
  const { record } = compaction;
  const base = entry ?? addTurn(undefined, { ...compaction, tokens: NO_TOKENS, warm: false, counts: false });
  return {
    ...base,
    compactions: (base.compactions ?? 0) + 1,
    freed: (base.freed ?? 0) + (record.after === undefined ? 0 : Math.max(0, record.before - record.after)),
  };
}

const NO_TOKENS: TurnTokens = { input: 0, output: 0, cachedRead: 0, cachedWrite: 0, total: 0 };

/** The day's entry with one more turn: the subject's latest title, person and type win. */
export function addTurn(entry: UsageEntry | undefined, turn: UsageTurn & { readonly counts?: false }): UsageEntry {
  const { tokens } = turn;
  return {
    ...entry,
    day: localDay(turn.at),
    floorId: turn.floorId,
    subject: turn.subject,
    turns: (entry?.turns ?? 0) + (turn.counts === false ? 0 : 1),
    input: (entry?.input ?? 0) + tokens.input,
    output: (entry?.output ?? 0) + tokens.output,
    cachedRead: (entry?.cachedRead ?? 0) + tokens.cachedRead,
    cachedWrite: (entry?.cachedWrite ?? 0) + tokens.cachedWrite,
    total: (entry?.total ?? 0) + tokens.total,
    resent: (entry?.resent ?? 0) + (turn.warm ? tokens.input + tokens.cachedWrite : 0),
  };
}
