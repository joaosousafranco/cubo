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
