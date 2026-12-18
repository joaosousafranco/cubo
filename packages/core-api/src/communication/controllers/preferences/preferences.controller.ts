import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../../../domain/services/settings-service/SettingsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class PreferencesController {
  constructor(private readonly settings: SettingsService) {}

  @Command('preferences.set')
  async set(
    @CommandInput('preferences.set') { key, value }: ParsedCommand<'preferences.set'>,
  ): Promise<CommandResult> {
    return commandResult(await this.settings.keepPreference(key, value));
  }
}
