import type { DeltaPick, ScenarioMark, SpecDelta, SpecScenario } from '@cubo/contract/kernel/Spec';

import type { ScenarioInput } from './SpecCapability';

/**
 * A top-level task's intended change to its floor's spec, kept by the task's id, with what checks found of its
 * scenarios. It lives in the floor's data, never on the task: a stale save of the task cannot drop a mark.
 */
export type SpecChange = {
  /** The top-level task's id. */
  readonly id: string;
  readonly floorId: string;
  readonly deltas: readonly SpecDelta[];
  readonly marks: readonly ScenarioMark[];
  /** When its plan was approved. */
  readonly approvedAt?: string;
  /** The task replaced the change after its plan was approved. */
  readonly changedAfterApproval?: true;
  /** What you picked for each out-of-date delta, by delta id. */
  readonly picks?: Readonly<Record<string, DeltaPick>>;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/**
 * One delta as a task writes it. It is flat, so every harness reads the tool's schema; what each kind needs is checked
 * when it is read: `add` names a capability (a kept one's id or name, or a new name) and gives a title, a statement and
 * scenarios; `change` names a kept requirement and gives what changes; `remove` names a kept requirement and says why.
 */
export type DeltaInput = {
  readonly kind: 'add' | 'change' | 'remove';
  readonly capability?: string;
  readonly description?: string;
  readonly requirement?: string;
  readonly title?: string;
  readonly statement?: string;
  readonly scenarios?: readonly ScenarioInput[];
  readonly why?: string;
};

/** What applying an intended change did: the titles of the requirements it wrote, and of those it skipped. */
export type SpecApplied = {
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
};

/** A scenario the floor's spec keeps that a task's intended change may contradict, and why the director thinks so. */
export type Contradiction = {
  readonly scenario: SpecScenario;
  readonly why: string;
};

/** What the director is asked about a task's intended change: who they are, the change, and the spec it touches. */
export type ContradictionQuestion = {
  readonly lead: { readonly name: string; readonly instructions?: string | undefined };
  readonly floorName: string;
  /** The change, described. */
  readonly change: string;
  /** Each kept capability the change touches, in full. */
  readonly context: string;
};
