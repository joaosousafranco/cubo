import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  moveConnector,
  moveFloor,
  movePlaybook,
  moveRule,
  moveStaff,
  moveTask,
  type TypeMoves,
} from '../../models/agent-type/TypeMoves';
import type { Connector } from '../../models/connector/Connector';
import type { Floor } from '../../models/floor/Floor';
import type { Playbook } from '../../models/playbook/Playbook';
import type { Rule } from '../../models/rule/Rule';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { StaffMember } from '../../models/staff/StaffMember';
import type { Task } from '../../models/task/Task';
import type { Identified, Repository } from '../../ports/Repository';

/** Where the office keeps what names an agent type by its id. */
export type TypeReferences = {
  readonly staff: Repository<StaffMember>;
  readonly floors: Repository<Floor>;
  readonly tasks: Repository<Task>;
  readonly rules: Repository<Rule>;
  readonly connectors: Repository<Connector>;
  readonly playbooks: Repository<Playbook>;
};

/** Moves everything that names an agent type that moved to another id: people, floors, tasks, rules, connectors, playbooks. */
export class AgentTypeMoves {
  constructor(private readonly references: TypeReferences) {}

  async apply(moves: TypeMoves): Promise<Result<void, StorageFailure>> {
    if (moves.size === 0) return Ok(undefined);
    const { staff, floors, tasks, rules, connectors, playbooks } = this.references;
    const steps = [
      () => rewrite(staff, (member) => moveStaff(member, moves)),
      () => rewrite(floors, (floor) => moveFloor(floor, moves)),
      () => rewrite(tasks, (task) => moveTask(task, moves)),
      () => rewrite(rules, (rule) => moveRule(rule, moves)),
      () => rewrite(connectors, (connector) => moveConnector(connector, moves)),
      () => rewrite(playbooks, (playbook) => movePlaybook(playbook, moves)),
    ];
    for (const step of steps) {
      const [, failure] = await step();
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }
}

/** Saves each item the move changes. */
async function rewrite<T extends Identified>(
  repository: Repository<T>,
  move: (item: T) => T,
): Promise<Result<void, StorageFailure>> {
  const [items, failure] = await repository.list();
  if (failure) return Fail(failure);
  for (const item of items) {
    const moved = move(item);
    if (JSON.stringify(moved) === JSON.stringify(item)) continue;
    const [, saveFailure] = await repository.save(moved);
    if (saveFailure) return Fail(saveFailure);
  }
  return Ok(undefined);
}
