/** The longest name of a capability in a floor's spec. */
export const CAPABILITY_NAME_MAX = 80;

export const CAPABILITY_DESCRIPTION_MAX = 200;

export const REQUIREMENT_TITLE_MAX = 120;

export const REQUIREMENT_STATEMENT_MAX = 600;

/** The longest "when" or "then" of a scenario. */
export const SCENARIO_PART_MAX = 300;

/** The most scenarios one requirement has. */
export const MAX_SCENARIOS = 10;

/** The most requirements one capability has. */
export const MAX_REQUIREMENTS = 50;

/** The most capabilities one floor's spec has. */
export const MAX_CAPABILITIES = 100;

/** One case of a requirement: when this happens, then this is what is true. */
export type SpecScenario = {
  readonly id: string;
  readonly when: string;
  readonly then: string;
};

/** What a capability must do, in a sentence, with the scenarios that show it. */
export type SpecRequirement = {
  readonly id: string;
  readonly title: string;
  readonly statement: string;
  readonly scenarios: readonly SpecScenario[];
};

/** Where a capability came from: you wrote it, the floor's interview found it, or a person proposed it from their task. */
export type SpecSource =
  | { readonly kind: 'you' }
  | { readonly kind: 'interview' }
  | { readonly kind: 'task'; readonly taskId: string; readonly title: string };

/** One thing the floor's product can do, with its requirements; a proposal until you keep it. */
export type SpecCapabilityView = {
  readonly id: string;
  readonly floorId: string;
  readonly name: string;
  readonly description: string;
  readonly requirements: readonly SpecRequirement[];
  /** False while it is a proposal waiting for you. */
  readonly kept: boolean;
  readonly source: SpecSource;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** The most deltas one task's intended change has. */
export const MAX_DELTAS = 20;

/** The longest evidence a check gives for a scenario: a test name, the end of a command's output, a screenshot's path. */
export const EVIDENCE_MAX = 2000;

/** The longest reason a task gives for removing a requirement. */
export const DELTA_WHY_MAX = 300;

/** The most requirements a notice names; past it, it says how many more. */
export const NOTICE_REQUIREMENTS_MAX = 10;

/** What a check found of a scenario. */
export const SCENARIO_OUTCOMES = ['verified', 'failed'] as const;

export type ScenarioOutcome = (typeof SCENARIO_OUTCOMES)[number];

/** What you pick for a delta that is out of date: apply it anyway, or skip it. */
export const DELTA_PICKS = ['apply', 'skip'] as const;

export type DeltaPick = (typeof DELTA_PICKS)[number];

/**
 * One change a task intends to make to its floor's spec: a requirement it adds (to a kept capability or a new one), one
 * it changes, or one it removes. A change or a removal keeps the requirement as it was when intended, its `base`.
 */
export type SpecDelta =
  | {
      readonly id: string;
      readonly kind: 'add';
      /** The capability's name: a kept one's, or a new one's. */
      readonly capability: string;
      /** The kept capability it goes into; none for a new capability. */
      readonly capabilityId?: string;
      /** A new capability's description. */
      readonly description?: string;
      readonly title: string;
      readonly statement: string;
      readonly scenarios: readonly SpecScenario[];
    }
  | {
      readonly id: string;
      readonly kind: 'change';
      readonly capabilityId: string;
      readonly requirementId: string;
      readonly title: string;
      readonly statement: string;
      readonly scenarios: readonly SpecScenario[];
      readonly base: SpecRequirement;
    }
  | {
      readonly id: string;
      readonly kind: 'remove';
      readonly capabilityId: string;
      readonly requirementId: string;
      readonly why: string;
      readonly base: SpecRequirement;
    };

/** What a check found of one scenario of an intended change, with its evidence. */
export type ScenarioMark = {
  readonly scenarioId: string;
  readonly outcome: ScenarioOutcome;
  readonly evidence: string;
  /** Who checked it. */
  readonly by: string;
  /** The task it was checked in. */
  readonly taskId: string;
  readonly at: string;
};

/** A top-level task's intended change to its floor's spec, with what checks found of its scenarios. */
export type SpecChangeView = {
  readonly taskId: string;
  readonly floorId: string;
  readonly deltas: readonly SpecDelta[];
  readonly marks: readonly ScenarioMark[];
  /** When its plan was approved. */
  readonly approvedAt?: string;
  /** The task replaced the change after its plan was approved. */
  readonly changedAfterApproval?: true;
  /** What you picked for each out-of-date delta, by delta id. */
  readonly picks?: Readonly<Record<string, DeltaPick>>;
  /** The ids of the deltas whose requirement changed or went since the task intended them. */
  readonly outdated: readonly string[];
  readonly updatedAt: string;
};
