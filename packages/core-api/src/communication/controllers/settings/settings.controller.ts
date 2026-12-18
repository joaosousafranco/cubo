import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../../../domain/services/settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRunner } from '../../../domain/services/task-runner/TaskRunner';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly runner: TaskRunner,
  ) {}

  /** New settings saved, the runner starts what the new limits now allow. */
  @Command('settings.update')
  async update(
    @CommandInput('settings.update') changes: ParsedCommand<'settings.update'>,
  ): Promise<CommandResult> {
    const result = await this.settings.update(changes);
    if (!result[1]) this.runner.pump();
    return commandResult(result);
  }
}
