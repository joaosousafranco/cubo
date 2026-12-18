/** What a workshop writes: an agent type (AGENT.md), a skill (SKILL.md) or a guard rail (RULE.md). */
export const WORKSHOP_KINDS = ['agentType', 'skill', 'rule'] as const;

export type WorkshopKind = (typeof WORKSHOP_KINDS)[number];
