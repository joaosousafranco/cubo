import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LibraryProposalsService } from '../../../domain/services/library-proposals-service/LibraryProposalsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class LibraryProposalsController {
  constructor(private readonly proposals: LibraryProposalsService) {}

  /** Keeps what a task proposed for the library: it joins the library and the hire lists. */
  @Command('libraryProposals.keep')
  async keep(
    @CommandInput('libraryProposals.keep') { kind, id }: ParsedCommand<'libraryProposals.keep'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.keep(kind, id)));
  }

  /** Drops what a task proposed. */
  @Command('libraryProposals.drop')
  async drop(
    @CommandInput('libraryProposals.drop') { kind, id }: ParsedCommand<'libraryProposals.drop'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.drop(kind, id)));
  }
}
