import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  MAX_CAPABILITIES,
  MAX_REQUIREMENTS,
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
  type SpecScenario,
} from '@cubo/contract/kernel/Spec';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidSpecFailure } from './InvalidSpecFailure';
import type {
  CapabilityInput,
  RequirementInput,
  ScenarioInput,
  SpecCapability,
} from './SpecCapability';

type Invalid = InvalidSpecFailure;

/** What a requirement says once read: its words trimmed and its scenarios with an id each. */
export type ReadRequirement = {
  readonly title: string;
  readonly statement: string;
  readonly scenarios: readonly SpecScenario[];
};

/** Reads what someone writes into a floor's spec: trims it, checks every limit, and says which field is wrong. */
@Injectable()
export class FloorSpec {
  /** Whether the floor has room for one more capability. */
  checkRoomForCapability(floorCapabilities: readonly SpecCapability[]): Result<void, Invalid> {
    return floorCapabilities.length >= MAX_CAPABILITIES
      ? Fail(
          new InvalidSpecFailure(
            'capabilities',
            `A floor's spec has at most ${MAX_CAPABILITIES} capabilities.`,
            'tooManyCapabilities',
          ),
        )
      : Ok(undefined);
  }

  /** Whether the capability has room for one more requirement. */
  checkRoomForRequirement(capability: SpecCapability): Result<void, Invalid> {
    return capability.requirements.length >= MAX_REQUIREMENTS
      ? Fail(
          new InvalidSpecFailure(
            'requirements',
            `A capability has at most ${MAX_REQUIREMENTS} requirements.`,
            'tooManyRequirements',
          ),
        )
      : Ok(undefined);
  }

  /** The capability's name and description as the spec keeps them; `others` are the floor's other capabilities. */
  readCapability(
    input: CapabilityInput,
    others: readonly SpecCapability[],
  ): Result<CapabilityInput, Invalid> {
    const name = this.line(input.name);
    if (!name) return Fail(new InvalidSpecFailure('name', 'Name the capability.', 'nameMissing'));
    if (name.length > CAPABILITY_NAME_MAX) {
      return Fail(
        new InvalidSpecFailure(
          'name',
          `Keep a capability's name under ${CAPABILITY_NAME_MAX} characters.`,
          'nameTooLong',
        ),
      );
    }
    const description = this.line(input.description);
    if (description.length > CAPABILITY_DESCRIPTION_MAX) {
      return Fail(
        new InvalidSpecFailure(
          'description',
          `Keep a capability's description under ${CAPABILITY_DESCRIPTION_MAX} characters.`,
          'descriptionTooLong',
        ),
      );
    }
    const taken = others.some((other) => other.name.toLowerCase() === name.toLowerCase());
    if (taken) {
      return Fail(
        new InvalidSpecFailure('name', 'The floor already has a capability by that name.', 'taken'),
      );
    }
    return Ok({ name, description });
  }

  /**
   * A requirement as the spec keeps it. A scenario whose id is one of `known` keeps it, any other gets a new id from
   * `newScenarioId`.
   */
  readRequirement(
    input: RequirementInput,
    known: readonly SpecScenario[],
    newScenarioId: () => string,
  ): Result<ReadRequirement, Invalid> {
    const title = this.line(input.title);
    if (!title)
      return Fail(new InvalidSpecFailure('title', 'Title the requirement.', 'titleMissing'));
    if (title.length > REQUIREMENT_TITLE_MAX) {
      return Fail(
        new InvalidSpecFailure(
          'title',
          `Keep a requirement's title under ${REQUIREMENT_TITLE_MAX} characters.`,
          'titleTooLong',
        ),
      );
    }
    const statement = this.line(input.statement);
    if (!statement)
      return Fail(new InvalidSpecFailure('statement', 'Say what it must do.', 'statementMissing'));
    if (statement.length > REQUIREMENT_STATEMENT_MAX) {
      return Fail(
        new InvalidSpecFailure(
          'statement',
          `Keep a requirement's statement under ${REQUIREMENT_STATEMENT_MAX} characters.`,
          'statementTooLong',
        ),
      );
    }
    const [scenarios, invalid] = this.readScenarios(input.scenarios, known, newScenarioId);
    if (invalid) return Fail(invalid);
    return Ok({ title, statement, scenarios });
  }

  /** A draft's requirements, each read as a new one. */
  readRequirements(
    inputs: readonly RequirementInput[],
    newScenarioId: () => string,
  ): Result<readonly ReadRequirement[], Invalid> {
    if (inputs.length > MAX_REQUIREMENTS) {
      return Fail(
        new InvalidSpecFailure(
          'requirements',
          `A capability has at most ${MAX_REQUIREMENTS} requirements.`,
          'tooManyRequirements',
        ),
      );
    }
    const read: ReadRequirement[] = [];
    for (const input of inputs) {
      const [requirement, invalid] = this.readRequirement(input, [], newScenarioId);
      if (invalid) return Fail(invalid);
      read.push(requirement);
    }
    return Ok(read);
  }

  private readScenarios(
    inputs: readonly ScenarioInput[],
    known: readonly SpecScenario[],
    newScenarioId: () => string,
  ): Result<readonly SpecScenario[], Invalid> {
    if (inputs.length === 0) {
      return Fail(
        new InvalidSpecFailure(
          'scenarios',
          'A requirement needs at least one scenario.',
          'noScenarios',
        ),
      );
    }
    if (inputs.length > MAX_SCENARIOS) {
      return Fail(
        new InvalidSpecFailure(
          'scenarios',
          `A requirement has at most ${MAX_SCENARIOS} scenarios.`,
          'tooManyScenarios',
        ),
      );
    }
    const ids = new Set(known.map((scenario) => scenario.id));
    const scenarios: SpecScenario[] = [];
    for (const input of inputs) {
      const when = this.line(input.when);
      if (!when)
        return Fail(
          new InvalidSpecFailure('when', 'Say when the scenario happens.', 'whenMissing'),
        );
      if (when.length > SCENARIO_PART_MAX) {
        return Fail(
          new InvalidSpecFailure(
            'when',
            `Keep a "when" under ${SCENARIO_PART_MAX} characters.`,
            'whenTooLong',
          ),
        );
      }
      const then = this.line(input.then);
      if (!then)
        return Fail(new InvalidSpecFailure('then', 'Say what happens then.', 'thenMissing'));
      if (then.length > SCENARIO_PART_MAX) {
        return Fail(
          new InvalidSpecFailure(
            'then',
            `Keep a "then" under ${SCENARIO_PART_MAX} characters.`,
            'thenTooLong',
          ),
        );
      }
      const kept = input.id !== undefined && ids.delete(input.id) ? input.id : undefined;
      scenarios.push({ id: kept ?? newScenarioId(), when, then });
    }
    return Ok(scenarios);
  }

  private line(text: string): string {
    return text.trim().replace(/\s*[\r\n\u2028\u2029]\s*/g, ' ');
  }
}
