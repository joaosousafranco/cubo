import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsRepository } from '../../../repositories/connectors-repository/ConnectorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybooksRepository } from '../../../repositories/playbooks-repository/PlaybooksRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesRepository } from '../../../repositories/rules-repository/RulesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksRepository } from '../../../repositories/tasks-repository/TasksRepository';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TypeMover } from '../../models/TypeMover';
import type { TypeMoves } from '../../models/TypeMoves';
import type { Identified, Repository } from '../../ports/Repository';

/** Moves everything that names an agent type that moved to another id: people, floors, tasks, rules, connectors, playbooks. */
@Injectable()
export class AgentTypeMoves {
  constructor(
    private readonly staff: StaffRepository,
    private readonly floors: FloorsRepository,
    private readonly tasks: TasksRepository,
    private readonly rules: RulesRepository,
    private readonly connectors: ConnectorsRepository,
    private readonly playbooks: PlaybooksRepository,
    private readonly typeMover: TypeMover,
  ) {}

  async apply(moves: TypeMoves): Promise<Result<void, StorageFailure>> {
    if (moves.size === 0) return Ok(undefined);
    const steps = [
      () => this.rewrite(this.staff, (member) => this.typeMover.moveStaff(member, moves)),
      () => this.rewrite(this.floors, (floor) => this.typeMover.moveFloor(floor, moves)),
      () => this.rewrite(this.tasks, (task) => this.typeMover.moveTask(task, moves)),
      () => this.rewrite(this.rules, (rule) => this.typeMover.moveRule(rule, moves)),
      () =>
        this.rewrite(this.connectors, (connector) =>
          this.typeMover.moveConnector(connector, moves),
        ),
      () =>
        this.rewrite(this.playbooks, (playbook) => this.typeMover.movePlaybook(playbook, moves)),
    ];
    for (const step of steps) {
      const [, failure] = await step();
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }

  /** Saves each item the move changes. */
  private async rewrite<T extends Identified>(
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
}
