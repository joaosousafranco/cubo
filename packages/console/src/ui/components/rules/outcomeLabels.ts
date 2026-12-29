import type { SentenceOutcome } from '@cubo/contract/kernel/Rules';

/** What a rule written as a sentence does, as each place that names it says it. */
export const OUTCOME_LABELS = {
  ask: 'sentenceRules.ask',
  block: 'sentenceRules.block',
} as const satisfies Record<SentenceOutcome, string>;
