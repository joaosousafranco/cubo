import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class TerminalsController {
  constructor(private readonly terminals: FloorTerminals) {}

  @Command('terminals.open')
  async open(
    @CommandInput('terminals.open') { floorId, cols, rows }: ParsedCommand<'terminals.open'>,
  ): Promise<CommandResult> {
    return commandResult(await this.terminals.start(floorId, { kind: 'you' }, { cols, rows }));
  }

  @Command('terminals.write')
  async write(
    @CommandInput('terminals.write') { tabId, data }: ParsedCommand<'terminals.write'>,
  ): Promise<CommandResult> {
    return commandResult(await this.terminals.input(tabId, data));
  }

  @Command('terminals.resize')
  async resize(
    @CommandInput('terminals.resize') { tabId, cols, rows }: ParsedCommand<'terminals.resize'>,
  ): Promise<CommandResult> {
    return commandResult(await this.terminals.resize(tabId, cols, rows));
  }

  @Command('terminals.close')
  async close(
    @CommandInput('terminals.close') { tabId }: ParsedCommand<'terminals.close'>,
  ): Promise<CommandResult> {
    return commandResult(await this.terminals.close(tabId));
  }
}
