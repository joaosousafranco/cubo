import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Automations } from '../../../domain/services/automations/Automations';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class AutomationsController {
  constructor(private readonly automations: Automations) {}

  @Command('automations.create')
  async create(
    @CommandInput('automations.create') {
      floorId,
      target,
      runMode,
      ...repeat
    }: ParsedCommand<'automations.create'>,
  ): Promise<CommandResult> {
    const [task, failure] = await this.automations.create({
      floorId,
      target,
      ...(runMode ? { runMode } : {}),
      repeat,
    });
    return commandResult(failure ? Fail(failure) : Ok({ taskId: task.id }));
  }

  @Command('automations.update')
  async update(
    @CommandInput('automations.update') { taskId, ...repeat }: ParsedCommand<'automations.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.automations.update(taskId, repeat)));
  }
}
