import type { CommandResult } from '@cubo/contract/contract/Commands';
import { Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../../../domain/services/tools-service/ToolsService';
import { Command, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class ToolsController {
  constructor(private readonly tools: ToolsService) {}

  /** Looks for the tools of the catalogue again, and answers once the new list is in the office. */
  @Command('tools.check')
  async check(): Promise<CommandResult> {
    await this.tools.check();
    return commandResult(Ok(undefined));
  }
}
