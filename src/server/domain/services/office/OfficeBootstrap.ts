import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../../models/agent-type/AgentType';
import {
  BUILT_IN_AGENT_TYPES,
  BUILT_IN_SUCCESSORS,
  builtInFingerprint,
  EARLIER_BUILT_IN_HARNESS_ID,
  EARLIER_BUILT_IN_TYPES,
} from '../../models/agent-type/BuiltInAgentTypes';
import type { TypeMoves } from '../../models/agent-type/TypeMoves';
import { BUILT_IN_HARNESSES } from '../../models/harness/BuiltInHarnesses';
import type { Harness } from '../../models/harness/Harness';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { Identified, Repository } from '../../ports/Repository';

type Moves = { apply(moves: TypeMoves): Promise<Result<void, StorageFailure>> };

/**
 * Seeds the built-in harnesses and agent types. Each built-in type is seeded once, and written down in `seeds`, so one the
 * user removes stays removed; one added in a later version is seeded then. A built-in still as an earlier office shipped
 * it is brought up to date, or moved to the type that took its place, with everything that names it; one the user changed
 * stays theirs. A built-in still on the harness it shipped with works on any harness: the office's own.
 */
export class OfficeBootstrap {
  constructor(
    private readonly harnesses: Repository<Harness>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly seeds: Repository<Identified>,
    private readonly moves: Moves,
  ) {}

  async seed(): Promise<Result<void, StorageFailure>> {
    const [harnesses, harnessFailure] = await this.harnesses.list();
    if (harnessFailure) return Fail(harnessFailure);
    for (const builtIn of BUILT_IN_HARNESSES) {
      const stored = harnesses.find((h) => h.id === builtIn.id);
      const [, failure] = await this.harnesses.save(
        stored?.probe ? { ...builtIn, env: stored.env, probe: stored.probe } : { ...builtIn, env: stored?.env ?? {} },
      );
      if (failure) return Fail(failure);
    }
    const [listed, typeFailure] = await this.agentTypes.list();
    if (typeFailure) return Fail(typeFailure);
    const [types, anyFailure] = await this.onAnyHarness(listed);
    if (anyFailure) return Fail(anyFailure);
    const [seeded, seedsFailure] = await this.seeds.list();
    if (seedsFailure) return Fail(seedsFailure);
    const done = types.length === 0 ? new Set<string>() : doneBefore(types, seeded);
    const [moves, moveFailure] = await this.succeed(types);
    if (moveFailure) return Fail(moveFailure);
    const [, upgradeFailure] = await this.upgrade(types);
    if (upgradeFailure) return Fail(upgradeFailure);
    for (const builtIn of BUILT_IN_AGENT_TYPES) {
      const movedTo = [...moves.values()].includes(builtIn.id);
      const known = done.has(builtIn.id) || movedTo || types.some((type) => type.id === builtIn.id);
      if (!known) {
        const [, failure] = await this.agentTypes.save(builtIn);
        if (failure) return Fail(failure);
      }
      if (!seeded.some((seed) => seed.id === builtIn.id)) {
        const [, failure] = await this.seeds.save({ id: builtIn.id });
        if (failure) return Fail(failure);
      }
    }
    return this.moves.apply(moves);
  }

  /**
   * Each built-in still on the harness every built-in once shipped with moves to any harness, so its people run on the
   * office's own; one the user moved to another harness, and the user's own types, keep theirs. The types as they are now.
   */
  private async onAnyHarness(types: readonly AgentType[]): Promise<Result<AgentType[], StorageFailure>> {
    const now: AgentType[] = [];
    for (const type of types) {
      if (!type.builtIn || type.harnessId !== EARLIER_BUILT_IN_HARNESS_ID) {
        now.push(type);
        continue;
      }
      const { harnessId: _shipped, ...onAny } = type;
      const [, failure] = await this.agentTypes.save(onAny);
      if (failure) return Fail(failure);
      now.push(onAny);
    }
    return Ok(now);
  }

  /**
   * Each built-in another took the place of: one still as shipped becomes its successor, keeping what the user chose for
   * it; one the user changed stays theirs, as a type of their own. The types that moved, old id to new.
   */
  private async succeed(types: readonly AgentType[]): Promise<Result<TypeMoves, StorageFailure>> {
    const moves = new Map<string, string>();
    for (const successor of BUILT_IN_AGENT_TYPES) {
      const oldId = PREDECESSORS.find(([, successorId]) => successorId === successor.id)?.[0];
      const stored = types.find((type) => type.id === oldId && type.builtIn);
      if (!oldId || !stored) continue;
      if (!asShipped(stored)) {
        const [, failure] = await this.agentTypes.save({ ...stored, builtIn: false });
        if (failure) return Fail(failure);
        continue;
      }
      if (!types.some((type) => type.id === successor.id)) {
        const [, failure] = await this.agentTypes.save(successorOf(successor, stored));
        if (failure) return Fail(failure);
      }
      const [, failure] = await this.agentTypes.remove(oldId);
      if (failure) return Fail(failure);
      moves.set(oldId, successor.id);
    }
    return Ok(moves);
  }

  /** Brings each built-in still as an earlier office shipped it up to date; one the user changed or removed stays so. */
  private async upgrade(types: readonly AgentType[]): Promise<Result<void, StorageFailure>> {
    for (const current of BUILT_IN_AGENT_TYPES) {
      const stored = types.find((type) => type.id === current.id && type.builtIn);
      if (!stored || !asShipped(stored)) continue;
      const [, failure] = await this.agentTypes.save({
        ...stored,
        title: current.title,
        description: current.description,
        instructions: current.instructions,
      });
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }
}

const PREDECESSORS = Object.entries(BUILT_IN_SUCCESSORS);

function asShipped(type: AgentType): boolean {
  return EARLIER_BUILT_IN_TYPES[type.id]?.includes(builtInFingerprint(type)) ?? false;
}

/** A successor to a built-in still as shipped: its own words, and what the user chose for the one it replaces. */
function successorOf(successor: AgentType, stored: AgentType): AgentType {
  const { id: _id, title: _title, description: _description, instructions: _instructions, ...chosen } = stored;
  return {
    ...successor,
    ...chosen,
    skills: [...new Set([stored.skills, successor.skills].flatMap((skills) => skills ?? []))],
  };
}

/**
 * The built-ins an office already seeded: those written down; for an office from before they were written down, the
 * product owner and each successor whose type the user had removed, so neither comes back.
 */
function doneBefore(types: readonly AgentType[], seeded: readonly Identified[]): Set<string> {
  if (seeded.length > 0) return new Set(seeded.map((seed) => seed.id));
  const removed = PREDECESSORS.filter(([oldId]) => !types.some((type) => type.id === oldId && type.builtIn)).map(
    ([, successorId]) => successorId,
  );
  return new Set(['product-owner', ...removed]);
}
