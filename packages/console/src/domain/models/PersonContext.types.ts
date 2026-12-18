import type { Usage } from '@cubo/contract/kernel/AgentActivity';
import type { CompactionRecord, FillTone } from '@cubo/contract/kernel/Compaction';
import type { PromptCache } from '@cubo/contract/kernel/Tokens';

/** How full the context of the session a person is busy in is, and how the office compacted it. */
export type PersonContext = {
  readonly usage: Usage;
  /** The share of the window it fills, as a whole percentage. */
  readonly fill: number;
  readonly tone: FillTone;
  /** The office's compactions of every session the person held, the oldest first. */
  readonly compactions: readonly CompactionRecord[];
  readonly cache?: PromptCache;
  readonly compacting: boolean;
};
