import type { ScenarioMark, SpecDelta, SpecScenario } from '@cubo/contract/kernel/Spec';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from './IntendedChanges';
import { LEAD_BRIEF_CHARS, LEAD_ROLE } from './LeadAnswer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';
import type { SpecCapability } from './SpecCapability';
import type { Contradiction, ContradictionQuestion, SpecChange } from './SpecChange';

/** What a change says when it has no deltas. */
export const NO_SPEC_CHANGE = 'No spec change.';

/** The most contradictions the director names about one change. */
export const CONTRADICTIONS_MAX = 3;

/** The longest reason for a contradiction the lead is told; the rest is cut. */
export const CONTRADICTION_WHY_MAX = 300;

/** A line of the director's answer that names a contradiction: the scenario's id, then why. */
const CONTRADICTION_LINE = /^CONTRADICTS\s+(\S+?)\s*:\s*(.*)$/i;

type Described = Pick<SpecChange, 'deltas' | 'marks'>;

/** Writes a task's intended change to its floor's spec for its agents: each delta, and what checks found. */
@Injectable()
export class SpecChangeText {
  constructor(
    private readonly intended: IntendedChanges,
    private readonly oracleText: OracleText,
  ) {}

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

  /** What the director is asked, once, about a change: whether it contradicts a scenario the spec keeps. */
  contradictionInstruction({ lead, floorName, change, context }: ContradictionQuestion): string {
    return [
      `You are ${lead.name}, the lead of the floor "${floorName}". ${LEAD_ROLE}`,
      ...(lead.instructions?.trim()
        ? [`Your own way of working:\n${this.oracleText.clip(lead.instructions, LEAD_BRIEF_CHARS)}`]
        : []),
      "A task's lead recorded how the task will change the floor's spec:",
      '<<<',
      change,
      '>>>',
      "What the floor's spec says now, in the capabilities the change touches:",
      '<<<',
      context,
      '>>>',
      'Say whether the change contradicts a scenario of the spec that it does not itself change or remove: a ' +
        'scenario that could no longer be true once the change is built.',
      `Reply "NONE" when nothing contradicts, or at most ${CONTRADICTIONS_MAX} lines "CONTRADICTS <scenario id>: <why, ` +
        'in one short sentence>". Reply nothing else.',
    ].join('\n');
  }

  /**
   * The contradictions the director named, at most {@link CONTRADICTIONS_MAX}, once each: only about a scenario of the
   * capabilities it was shown, in a requirement the change does not itself change or remove (`touched`).
   */
  parseContradiction(
    answer: string,
    capabilities: readonly SpecCapability[],
    touched: readonly string[],
  ): readonly Contradiction[] {
    const scenarios = new Map(
      capabilities
        .flatMap((capability) => capability.requirements)
        .filter((requirement) => !touched.includes(requirement.id))
        .flatMap((requirement) => requirement.scenarios)
        .map((scenario) => [scenario.id, scenario]),
    );
    const found: Contradiction[] = [];
    for (const raw of answer.split('\n')) {
      const [, id = '', said = ''] = CONTRADICTION_LINE.exec(raw.trim()) ?? [];
      const scenario = scenarios.get(id);
      const why = this.oracleText.clip(
        this.oracleText.trimChars(said.trim(), '"*`'),
        CONTRADICTION_WHY_MAX,
      );
      if (!scenario || !why || found.some((each) => each.scenario.id === id)) continue;
      found.push({ scenario, why });
      if (found.length === CONTRADICTIONS_MAX) break;
    }
    return found;
  }

  /** What the director tells a task's lead about the scenarios its change may contradict. */
  contradictionMessage(leadName: string, found: readonly Contradiction[]): string {
    return [
      `[${leadName}, the floor director] Your intended change may contradict the floor's spec:`,
      ...found.map(
        ({ scenario, why }) =>
          `- ${scenario.id} When ${scenario.when}, then ${scenario.then}: ${why}`,
      ),
      'If the change should alter those scenarios, add them to it with spec_intend; otherwise keep to them.',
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
