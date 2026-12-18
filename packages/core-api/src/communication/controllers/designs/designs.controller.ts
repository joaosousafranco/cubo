import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignRules } from '../../../domain/models/DesignRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DeckExports } from '../../../domain/services/deck-exports/DeckExports';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignStudio } from '../../../domain/services/design-studio/DesignStudio';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class DesignsController {
  constructor(
    private readonly designs: DesignStudio,
    private readonly deckExports: DeckExports,
    private readonly designRules: DesignRules,
  ) {}

  @Command('designs.pages')
  async pages(
    @CommandInput('designs.pages') { designId }: ParsedCommand<'designs.pages'>,
  ): Promise<CommandResult> {
    const [design, failure] = this.designs.get(designId);
    return commandResult(failure ? Fail(failure) : Ok(this.designRules.pagesOf(design)));
  }

  @Command('designs.vote')
  async vote(
    @CommandInput('designs.vote') { designId, optionId, note }: ParsedCommand<'designs.vote'>,
  ): Promise<CommandResult> {
    return commandResult(await this.designs.vote(designId, optionId, note));
  }

  @Command('designs.feedback')
  async feedback(
    @CommandInput('designs.feedback') {
      designId,
      text,
      ...place
    }: ParsedCommand<'designs.feedback'>,
  ): Promise<CommandResult> {
    return commandResult(await this.designs.feedback(designId, text, place));
  }

  @Command('designs.remove')
  async remove(
    @CommandInput('designs.remove') { designId }: ParsedCommand<'designs.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.designs.remove(designId));
  }

  @Command('designs.export')
  async export(
    @CommandInput('designs.export') { designId, format, language }: ParsedCommand<'designs.export'>,
  ): Promise<CommandResult> {
    return commandResult(await this.deckExports.export(designId, format, language ?? 'en'));
  }
}
