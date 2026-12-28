/**
 * Limits the office enforces, checks that gate a step, instructions that guide the work, sentences a reviewer reads each
 * request against, and requests that go ahead without asking: `allow`, a rule you typed, which covers any request with
 * its title, and `exact`, made with "Always", which covers that very request alone. An office from before `exact` rules
 * keeps them and allows nothing from them.
 */
export const RULE_KINDS = ['limit', 'check', 'instruction', 'allow', 'exact', 'sentence'] as const;

export type RuleKind = (typeof RULE_KINDS)[number];

/** What a rule written as a sentence does to a request the reviewer finds under it. */
export const SENTENCE_OUTCOMES = ['block', 'ask'] as const;

export type SentenceOutcome = (typeof SENTENCE_OUTCOMES)[number];

/** What a limit stops: editing files whose path matches, or running commands that match. */
export const LIMIT_TARGETS = ['path', 'command'] as const;

export type LimitTarget = (typeof LIMIT_TARGETS)[number];
