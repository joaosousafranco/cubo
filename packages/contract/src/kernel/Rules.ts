/**
 * Limits the office enforces, checks that gate a step, instructions that guide the work, and requests you allowed for good
 * (the same request goes ahead without asking).
 */
export const RULE_KINDS = ['limit', 'check', 'instruction', 'allow'] as const;

export type RuleKind = (typeof RULE_KINDS)[number];

/** What a limit stops: editing files whose path matches, or running commands that match. */
export const LIMIT_TARGETS = ['path', 'command'] as const;

export type LimitTarget = (typeof LIMIT_TARGETS)[number];
