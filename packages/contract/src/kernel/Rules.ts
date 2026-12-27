/**
 * Limits the office enforces, checks that gate a step, instructions that guide the work, and requests you allowed for good
 * (the same request goes ahead without asking), and sentences a reviewer reads each request against.
 */
export const RULE_KINDS = ['limit', 'check', 'instruction', 'allow', 'sentence'] as const;

export type RuleKind = (typeof RULE_KINDS)[number];

/** What a rule written as a sentence does to a request the reviewer finds under it. */
export const SENTENCE_OUTCOMES = ['block', 'ask'] as const;

export type SentenceOutcome = (typeof SENTENCE_OUTCOMES)[number];

/** What a limit stops: editing files whose path matches, or running commands that match. */
export const LIMIT_TARGETS = ['path', 'command'] as const;

export type LimitTarget = (typeof LIMIT_TARGETS)[number];
