import { Injectable } from '@nestjs/common';
import type { SpecCapability } from './SpecCapability';

/** The most capabilities the spec's index names; the rest are counted. */
export const INDEX_MAX = 40;

/** What a spec says when it has nothing kept. */
export const NO_SPEC = 'The floor has no spec yet.';

/** Writes a floor's spec for its agents: the index a task starts with, and a capability in full. */
@Injectable()
export class SpecText {
  /** The block a task's first prompt carries: each kept capability in a line. Empty without capabilities. */
  indexBlock(capabilities: readonly SpecCapability[]): string {
    if (capabilities.length === 0) return '';
    const lines = capabilities
      .slice(0, INDEX_MAX)
      .map(
        (capability) =>
          `- ${capability.name}: ${capability.description} (${capability.requirements.length} requirements)`,
      );
    const more = capabilities.length - INDEX_MAX;
    return [
      "[Floor spec: what this floor's product does — read a capability with spec_read]",
      ...lines,
      ...(more > 0 ? [`- … and ${more} more`] : []),
    ]
      .join('\n')
      .concat('\n\n');
  }

  /** A capability in full: its name, its description, and each requirement with its scenarios. */
  capabilityText(capability: SpecCapability): string {
    return [
      capability.name,
      capability.description,
      ...capability.requirements.flatMap((requirement) => [
        `${requirement.id} ${requirement.title}: ${requirement.statement}`,
        ...requirement.scenarios.map(
          (scenario) => `  ${scenario.id} When ${scenario.when}, then ${scenario.then}`,
        ),
      ]),
    ].join('\n');
  }
}
