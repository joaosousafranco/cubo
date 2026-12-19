import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class ScriptsController {
  constructor(private readonly scripts: KeptScriptsService) {}

  @Command('scripts.keep')
  async keep(
    @CommandInput('scripts.keep') { scriptId }: ParsedCommand<'scripts.keep'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.scripts.keep(scriptId)));
  }

  @Command('scripts.update')
  async update(
    @CommandInput('scripts.update') { scriptId, ...details }: ParsedCommand<'scripts.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.scripts.update(scriptId, details)));
  }

  @Command('scripts.drop')
  async drop(
    @CommandInput('scripts.drop') { scriptId }: ParsedCommand<'scripts.drop'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.scripts.drop(scriptId)));
  }

  @Command('scripts.remove')
  async remove(
    @CommandInput('scripts.remove') { scriptId }: ParsedCommand<'scripts.remove'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.scripts.remove(scriptId)));
  }

  /** Moves a script to every floor or back to its own. */
  @Command('scripts.setScope')
  async setScope(
    @CommandInput('scripts.setScope') { scriptId, scope }: ParsedCommand<'scripts.setScope'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.scripts.setScope(scriptId, scope)));
  }
}
