import { Injectable } from '@nestjs/common';
import type { SpecCapability } from './SpecCapability';

/** The most capabilities the spec's index names; the rest are counted. */
export const INDEX_MAX = 40;

/** What a spec says when it has nothing kept. */
export const NO_SPEC = 'The floor has no spec yet.';

/** Writes a floor's spec for its agents: the index a task starts with, and a capability in full. */
@Injectable()
export class SpecText {
  /**
   * The block a task's first prompt carries: each kept capability in a line, by name in any case as the Spec tab lists
   * them, so the ones named past the limit are always the same. Empty without capabilities.
   */
  indexBlock(capabilities: readonly SpecCapability[]): string {
    if (capabilities.length === 0) return '';
    return [
      "[Floor spec: what this floor's product does — read a capability with spec_read]",
      ...this.byName(capabilities).map((capability) => this.indexLine(capability)),
      ...this.more(capabilities).map((more) => `- ${more}`),
    ]
      .join('\n')
      .concat('\n\n');
  }

  /** The capabilities' names in one line, in the index's order and limit, the rest counted. Empty without any. */
  names(capabilities: readonly SpecCapability[]): string {
    return [
      this.byName(capabilities)
        .map((capability) => capability.name)
        .join(', '),
      ...this.more(capabilities),
    ]
      .join(' ')
      .trim();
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

  /** The first capabilities by name in any case, as many as the index names. */
  private byName(capabilities: readonly SpecCapability[]): SpecCapability[] {
    return [...capabilities]
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
      .slice(0, INDEX_MAX);
  }

  /** How many capabilities are past the limit, said once, or nothing. */
  private more(capabilities: readonly SpecCapability[]): string[] {
    const more = capabilities.length - INDEX_MAX;
    return more > 0 ? [`… and ${more} more`] : [];
  }

  private indexLine(capability: SpecCapability): string {
    const count = capability.requirements.length;
    const requirements = `(${count} ${count === 1 ? 'requirement' : 'requirements'})`;
    return capability.description
      ? `- ${capability.name}: ${capability.description} ${requirements}`
      : `- ${capability.name} ${requirements}`;
  }
}
