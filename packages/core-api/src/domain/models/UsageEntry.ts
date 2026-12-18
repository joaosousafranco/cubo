import type { UsageSource } from '@cubo/contract/contract/Usage';
import type { CompactionRecord } from '@cubo/contract/kernel/Compaction';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';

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
/** A compaction the office ran, to add to the ledger. */
export type UsageCompaction = {
  readonly at: string;
  readonly floorId: string;
  readonly subject: UsageSubject;
  readonly record: CompactionRecord;
};
