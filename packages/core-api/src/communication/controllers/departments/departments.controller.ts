import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsService } from '../../../domain/services/floors-service/FloorsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class DepartmentsController {
  constructor(private readonly floors: FloorsService) {}

  @Command('departments.add')
  async add(
    @CommandInput('departments.add') { floorId, ...input }: ParsedCommand<'departments.add'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.addDepartment(floorId, input));
  }

  @Command('departments.update')
  async update(
    @CommandInput('departments.update') {
      floorId,
      departmentId,
      ...changes
    }: ParsedCommand<'departments.update'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.updateDepartment(floorId, departmentId, changes));
  }

  @Command('departments.remove')
  async remove(
    @CommandInput('departments.remove') {
      floorId,
      departmentId,
      moveTo,
    }: ParsedCommand<'departments.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.removeDepartment(floorId, departmentId, moveTo));
  }
}
