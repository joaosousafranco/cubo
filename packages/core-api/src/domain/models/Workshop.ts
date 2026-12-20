import type { LimitTarget, RuleKind } from '@cubo/contract/kernel/Rules';
import type { WorkshopKind, WorkshopSecretField } from '@cubo/contract/kernel/Workshops';

/**
 * A conversation with an agent that writes an agent type, a skill, a guard rail, a playbook, a connection or a harness
 * with the user, in a scratch folder of its own. Its draft is the one file it writes there; a workshop that changes something starts from that thing's file
 * (`base`). Workshops live while the office runs: closing one deletes its folder and whatever was not saved.
 */
export type Workshop = {
  readonly id: string;
  readonly kind: WorkshopKind;
  readonly title: string;
  readonly folder: string;
  readonly startedAt: string;
  /** The floor whose library a new one goes to; left out, every floor's. */
  readonly floorId?: string;
  /** What it changes: an agent type's, a skill's, a playbook's, a connection's or a harness's id. */
  readonly targetId?: string;
  /** The file it started from, when it changes something. */
  readonly base?: string;
  /** What the agent has written so far, read after each of its turns. */
  readonly draft?: string;
  /** The values its draft needs the user to type when they save; never the values themselves. */
  readonly secretFields?: readonly WorkshopSecretField[];
};

/** The file each kind of workshop writes in its folder. */
export const DRAFT_FILES: Readonly<Record<WorkshopKind, string>> = {
  agentType: 'AGENT.md',
  skill: 'SKILL.md',
  rule: 'RULE.md',
  playbook: 'PLAYBOOK.md',
  connection: 'CONNECTION.md',
  harness: 'HARNESS.md',
};
/**
 * What a workshop's save needs beside its draft: what it changes, the floor a new one goes to, and the values the user
 * typed for its secret fields (by field name), which go straight to the office's secret store.
 */
export type WorkshopSaveOptions = {
  readonly targetId?: string;
  readonly floorId?: string;
  readonly secrets?: Readonly<Record<string, string>>;
};

/** A guard rail as a RULE.md reads it. */
export type RuleDraft = {
  readonly kind: RuleKind;
  readonly title: string;
  readonly text: string;
  readonly limitOn?: LimitTarget;
};
