import type { ScenarioMark, SpecDelta, SpecScenario } from '@cubo/contract/kernel/Spec';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from './IntendedChanges';
import type { SpecChange } from './SpecChange';

/** What a change says when it has no deltas. */
export const NO_SPEC_CHANGE = 'No spec change.';

type Described = Pick<SpecChange, 'deltas' | 'marks'>;

/** Writes a task's intended change to its floor's spec for its agents: each delta, and what checks found. */
@Injectable()
export class SpecChangeText {
  constructor(private readonly intended: IntendedChanges) {}

  /** One line per delta, each scenario under it with its latest mark. */
  describe(change: Described): string {
    if (change.deltas.length === 0) return NO_SPEC_CHANGE;
    return change.deltas
      .flatMap((delta) => [
        this.deltaLine(delta),
        ...(delta.kind === 'remove' ? [] : delta.scenarios).map((scenario) =>
          this.scenarioLine(scenario, change.marks),
        ),
      ])
      .join('\n');
  }

  /** How many of the change's scenarios are verified, of how many. */
  tally(change: Described): { verified: number; total: number } {
    const scenarios = this.intended.scenarios(change.deltas);
    return {
      verified: scenarios.filter(
        (scenario) => this.outcomeOf(scenario, change.marks) === 'verified',
      ).length,
      total: scenarios.length,
    };
  }

  /** The scenarios a colleague owns, as their brief carries them; nothing when they own none. */
  briefBlock(scenarios: readonly SpecScenario[]): string {
    if (scenarios.length === 0) return '';
    return [
      '\n\nScenarios you own: check each and mark it with spec_verify (verified or failed, with evidence).',
      ...scenarios.map(
        (scenario) => `- ${scenario.id} When ${scenario.when}, then ${scenario.then}`,
      ),
    ].join('\n');
  }

  private deltaLine(delta: SpecDelta): string {
    if (delta.kind === 'add') return `+ ${delta.capability}: ${delta.title}`;
    if (delta.kind === 'change') return `~ ${delta.requirementId} ${delta.title}`;
    return `- ${delta.requirementId} ${delta.base.title} (${delta.why})`;
  }

  private scenarioLine(scenario: SpecScenario, marks: readonly ScenarioMark[]): string {
    return `  ${scenario.id} When ${scenario.when}, then ${scenario.then} [${this.outcomeOf(scenario, marks)}]`;
  }

  private outcomeOf(scenario: SpecScenario, marks: readonly ScenarioMark[]): string {
    return marks.find((mark) => mark.scenarioId === scenario.id)?.outcome ?? 'unmarked';
  }
}
