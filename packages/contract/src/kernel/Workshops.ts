/**
 * What a workshop writes: an agent type (AGENT.md), a skill (SKILL.md), a guard rail (RULE.md) or a playbook
 * (PLAYBOOK.md).
 */
export const WORKSHOP_KINDS = ['agentType', 'skill', 'rule', 'playbook'] as const;

export type WorkshopKind = (typeof WORKSHOP_KINDS)[number];
