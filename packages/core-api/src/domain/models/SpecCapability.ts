import type { SpecRequirement, SpecSource } from '@cubo/contract/kernel/Spec';

/** One thing a floor's product can do, with its requirements; a proposal until you keep it. */
export type SpecCapability = {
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

/** What a capability says, as someone writes it. */
export type CapabilityInput = {
  readonly name: string;
  readonly description: string;
};

/** A scenario as someone writes it: one with an id keeps it, one without gets a new id. */
export type ScenarioInput = {
  readonly id?: string;
  readonly when: string;
  readonly then: string;
};

/** What a requirement says, as someone writes it. */
export type RequirementInput = {
  readonly title: string;
  readonly statement: string;
  readonly scenarios: readonly ScenarioInput[];
};

/** A proposed capability with its requirements, before it has ids. */
export type CapabilityDraft = CapabilityInput & {
  readonly requirements: readonly RequirementInput[];
};
