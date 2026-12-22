import type { OfficeToolName } from './OfficeTools';
import type { RunMode } from './RunMode';

/**
 * What a workshop writes: an agent type (AGENT.md), a skill (SKILL.md), a guard rail (RULE.md), a playbook
 * (PLAYBOOK.md), a connection (CONNECTION.md) or a harness (HARNESS.md).
 */
export const WORKSHOP_KINDS = [
  'agentType',
  'skill',
  'rule',
  'playbook',
  'connection',
  'harness',
] as const;

export type WorkshopKind = (typeof WORKSHOP_KINDS)[number];

/** The secret field a connection's workshop asks for at save: its token, key or password. */
export const CONNECTION_SIGN_IN_FIELD = 'sign-in';

/**
 * A value the user types when they save a workshop, never shown to its agent: a connection's sign-in
 * (`CONNECTION_SIGN_IN_FIELD`) or a harness's environment variable, by name. `kept` says a value is already stored, so a
 * blank field keeps it.
 */
export type WorkshopSecretField = { readonly name: string; readonly kept: boolean };

/**
 * The settings the user chose in an agent type's form before its workshop opened: only the ones they changed from their
 * defaults. The workshop's agent keeps them in the AGENT.md it writes.
 */
export type WorkshopPreferences = {
  readonly defaultRunMode?: RunMode;
  readonly model?: string;
  readonly effort?: string;
  readonly tools?: readonly OfficeToolName[];
  readonly skills?: readonly string[];
  readonly recurrent?: boolean;
  readonly mayWrite?: boolean;
  readonly mayRun?: boolean;
};
