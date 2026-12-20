import {
  DELTA_WHY_MAX,
  EVIDENCE_MAX,
  MAX_DELTAS,
  type ScenarioMark,
  type SpecDelta,
  type SpecRequirement,
  type SpecScenario,
} from '@cubo/contract/kernel/Spec';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorSpec, type ReadRequirement } from './FloorSpec';
import { InvalidSpecChangeFailure } from './InvalidSpecChangeFailure';
import type { InvalidSpecFailure } from './InvalidSpecFailure';
import type { SpecCapability } from './SpecCapability';
import type { DeltaInput } from './SpecChange';

type Invalid = InvalidSpecChangeFailure | InvalidSpecFailure;

/** A delta about a requirement the spec has: a change or a removal. */
type BasedDelta = Extract<SpecDelta, { readonly kind: 'change' | 'remove' }>;

/** A requirement of the spec, with the capability it is in. */
type Found = { readonly capability: SpecCapability; readonly requirement: SpecRequirement };

/** How new ids are made while a change is read. */
export type ChangeIds = { delta(): string; scenario(): string };

/** A check of a scenario as someone gives it, before it is dated. */
export type MarkInput = Omit<ScenarioMark, 'at'>;

/**
 * The rules of a task's intended change to its floor's spec: reading what the task writes into deltas, finding the
 * deltas the spec moved past, and keeping what checks found of its scenarios.
 */
@Injectable()
export class IntendedChanges {
  constructor(private readonly floorSpec: FloorSpec) {}

  /**
   * The deltas a task writes, read against the floor's kept capabilities. A scenario given with an id among `known`
   * (the previous change's scenarios) or the changed requirement's own keeps it, once across the change; any other gets
   * a new id. A known id another kept requirement holds is never kept, so no two requirements share a scenario id.
   */
  read(
    inputs: readonly DeltaInput[],
    kept: readonly SpecCapability[],
    known: readonly SpecScenario[],
    ids: ChangeIds,
  ): Result<readonly SpecDelta[], Invalid> {
    if (inputs.length > MAX_DELTAS) {
      return Fail(
        new InvalidSpecChangeFailure(
          `An intended change has at most ${MAX_DELTAS} deltas: split the work.`,
        ),
      );
    }
    // A known id a kept requirement holds is that requirement's: only a change of it keeps the id.
    const held = new Set(
      kept.flatMap((capability) =>
        capability.requirements.flatMap((r) => r.scenarios.map((scenario) => scenario.id)),
      ),
    );
    const free = known.filter((scenario) => !held.has(scenario.id));
    const used = new Set<string>();
    const touched = new Set<string>();
    const deltas: SpecDelta[] = [];
    for (const input of inputs) {
      const unused = (scenarios: readonly SpecScenario[]) =>
        scenarios.filter((scenario) => !used.has(scenario.id));
      const [delta, invalid] = this.readDelta(input, kept, unused(free), unused, touched, ids);
      if (invalid) return Fail(invalid);
      for (const scenario of this.scenarios([delta])) used.add(scenario.id);
      deltas.push(delta);
    }
    return Ok(deltas);
  }

  /** The ids of the changes and removals whose requirement is gone or no longer as the change found it. */
  outdated(deltas: readonly SpecDelta[], kept: readonly SpecCapability[]): readonly string[] {
    return deltas
      .filter((delta) => this.based(delta))
      .filter((delta) => {
        const now = this.find(kept, delta.requirementId);
        return (
          !now ||
          now.capability.id !== delta.capabilityId ||
          !this.same(now.requirement, delta.base)
        );
      })
      .map((delta) => delta.id);
  }

  /** The scenarios the change adds or changes to. */
  scenarios(deltas: readonly SpecDelta[]): readonly SpecScenario[] {
    return deltas.flatMap((delta) => (delta.kind === 'remove' ? [] : delta.scenarios));
  }

  /** The ids of the requirements the change changes or removes. */
  touched(deltas: readonly SpecDelta[]): readonly string[] {
    return deltas.flatMap((delta) => (delta.kind === 'add' ? [] : [delta.requirementId]));
  }

  /**
   * The marks a replaced change keeps: those of scenarios the new change still has in the same words. A scenario
   * reworded keeps its id but loses its mark: what was checked is no longer what it says.
   */
  keptMarks(
    marks: readonly ScenarioMark[],
    previous: readonly SpecDelta[],
    next: readonly SpecDelta[],
  ): readonly ScenarioMark[] {
    const before = new Map(this.scenarios(previous).map((scenario) => [scenario.id, scenario]));
    const unchanged = new Set(
      this.scenarios(next)
        .filter((scenario) => {
          const was = before.get(scenario.id);
          return was?.when === scenario.when && was.then === scenario.then;
        })
        .map((scenario) => scenario.id),
    );
    return marks.filter((mark) => unchanged.has(mark.scenarioId));
  }

  /** The marks with this one as its scenario's latest. */
  withMark(marks: readonly ScenarioMark[], mark: ScenarioMark): readonly ScenarioMark[] {
    return [...marks.filter((each) => each.scenarioId !== mark.scenarioId), mark];
  }

  /** A check of one of the change's scenarios, its evidence trimmed. */
  readMark(
    deltas: readonly SpecDelta[],
    mark: MarkInput,
  ): Result<MarkInput, InvalidSpecChangeFailure> {
    if (!this.scenarios(deltas).some((scenario) => scenario.id === mark.scenarioId)) {
      return Fail(
        new InvalidSpecChangeFailure(
          `The intended change has no scenario ${mark.scenarioId}: read the change for its scenarios' ids.`,
        ),
      );
    }
    const evidence = mark.evidence.trim();
    if (!evidence) {
      return Fail(
        new InvalidSpecChangeFailure(
          "Give the evidence: a test's name, the end of a command's output or a screenshot's path.",
        ),
      );
    }
    if (evidence.length > EVIDENCE_MAX) {
      return Fail(
        new InvalidSpecChangeFailure(`Keep the evidence under ${EVIDENCE_MAX} characters.`),
      );
    }
    return Ok({ ...mark, evidence });
  }

  private readDelta(
    input: DeltaInput,
    kept: readonly SpecCapability[],
    known: readonly SpecScenario[],
    unused: (scenarios: readonly SpecScenario[]) => readonly SpecScenario[],
    touched: Set<string>,
    ids: ChangeIds,
  ): Result<SpecDelta, Invalid> {
    if (input.kind === 'add') return this.readAdd(input, kept, known, ids);
    const [found, notFound] = this.requirementOf(input, kept, touched);
    if (notFound) return Fail(notFound);
    const { capability, requirement } = found;
    if (input.kind === 'remove') {
      const why = input.why?.trim() ?? '';
      if (!why) {
        return Fail(new InvalidSpecChangeFailure(`Say why requirement ${requirement.id} goes.`));
      }
      if (why.length > DELTA_WHY_MAX) {
        return Fail(
          new InvalidSpecChangeFailure(
            `Keep why requirement ${requirement.id} goes under ${DELTA_WHY_MAX} characters.`,
          ),
        );
      }
      return Ok({
        id: ids.delta(),
        kind: 'remove',
        capabilityId: capability.id,
        requirementId: requirement.id,
        why,
        base: requirement,
      });
    }
    const [read, invalid] = this.floorSpec.readRequirement(
      {
        title: input.title ?? requirement.title,
        statement: input.statement ?? requirement.statement,
        scenarios: input.scenarios ?? requirement.scenarios,
      },
      [...unused(requirement.scenarios), ...known],
      ids.scenario,
    );
    if (invalid) return Fail(invalid);
    if (this.saysTheSame(read, requirement)) {
      return Fail(
        new InvalidSpecChangeFailure(
          `The change to requirement ${requirement.id} changes nothing: give what changes.`,
        ),
      );
    }
    return Ok({
      id: ids.delta(),
      kind: 'change',
      capabilityId: capability.id,
      requirementId: requirement.id,
      ...read,
      base: requirement,
    });
  }

  private readAdd(
    input: DeltaInput,
    kept: readonly SpecCapability[],
    known: readonly SpecScenario[],
    ids: ChangeIds,
  ): Result<SpecDelta, Invalid> {
    const named = input.capability?.trim() ?? '';
    if (!named) {
      return Fail(
        new InvalidSpecChangeFailure(
          "Name the capability an added requirement goes into: a kept one's id or name, or a new name.",
        ),
      );
    }
    const [head, headInvalid] = this.capabilityOf(named, input.description, kept);
    if (headInvalid) return Fail(headInvalid);
    const [read, invalid] = this.floorSpec.readRequirement(
      {
        title: input.title ?? '',
        statement: input.statement ?? '',
        scenarios: input.scenarios ?? [],
      },
      known,
      ids.scenario,
    );
    if (invalid) return Fail(invalid);
    return Ok({ id: ids.delta(), kind: 'add', ...head, ...read });
  }

  /** A kept capability found by its id or its name in any case, or a new one read from its name and description. */
  private capabilityOf(
    named: string,
    description: string | undefined,
    kept: readonly SpecCapability[],
  ): Result<
    { readonly capability: string; readonly capabilityId?: string; readonly description?: string },
    InvalidSpecFailure
  > {
    const found = kept.find(
      (capability) =>
        capability.id === named || capability.name.toLowerCase() === named.toLowerCase(),
    );
    if (found) return Ok({ capability: found.name, capabilityId: found.id });
    const [read, invalid] = this.floorSpec.readCapability(
      { name: named, description: description ?? '' },
      [],
    );
    if (invalid) return Fail(invalid);
    return Ok({
      capability: read.name,
      ...(read.description ? { description: read.description } : {}),
    });
  }

  private requirementOf(
    input: DeltaInput,
    kept: readonly SpecCapability[],
    touched: Set<string>,
  ): Result<Found, InvalidSpecChangeFailure> {
    const id = input.requirement?.trim() ?? '';
    if (!id) {
      return Fail(
        new InvalidSpecChangeFailure('A change or a removal names the requirement by its id.'),
      );
    }
    if (touched.has(id)) {
      return Fail(
        new InvalidSpecChangeFailure(
          `Requirement ${id} is in the change twice: give it one delta.`,
        ),
      );
    }
    const found = this.find(kept, id);
    if (!found) {
      return Fail(
        new InvalidSpecChangeFailure(
          `The floor's spec has no requirement ${id}: read the spec for its ids.`,
        ),
      );
    }
    touched.add(id);
    return Ok(found);
  }

  private find(kept: readonly SpecCapability[], requirementId: string): Found | undefined {
    for (const capability of kept) {
      const requirement = capability.requirements.find((r) => r.id === requirementId);
      if (requirement) return { capability, requirement };
    }
    return undefined;
  }

  private based(delta: SpecDelta): delta is BasedDelta {
    return delta.kind !== 'add';
  }

  /** Whether a change says what the requirement already says, its scenarios' ids aside. */
  private saysTheSame(read: ReadRequirement, requirement: SpecRequirement): boolean {
    return (
      read.title === requirement.title &&
      read.statement === requirement.statement &&
      read.scenarios.length === requirement.scenarios.length &&
      read.scenarios.every(
        (scenario, index) =>
          scenario.when === requirement.scenarios[index]?.when &&
          scenario.then === requirement.scenarios[index]?.then,
      )
    );
  }

  /** Whether a requirement is as it was, its scenarios' ids included. */
  private same(now: SpecRequirement, base: SpecRequirement): boolean {
    return (
      now.title === base.title &&
      now.statement === base.statement &&
      now.scenarios.length === base.scenarios.length &&
      now.scenarios.every(
        (scenario, index) =>
          scenario.id === base.scenarios[index]?.id &&
          scenario.when === base.scenarios[index]?.when &&
          scenario.then === base.scenarios[index]?.then,
      )
    );
  }
}
