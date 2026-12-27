import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Ok } from '@jsfsi-core/ts-crossplatform';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsService } from '../../../domain/services/tool-proposals-service/ToolProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../../../domain/services/tools-service/ToolsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class ToolsController {
  constructor(
    private readonly tools: ToolsService,
    private readonly proposals: ToolProposalsService,
  ) {}

  /** Looks for the tools of the catalogue again, and answers once the new list is in the office. */
  @Command('tools.check')
  async check(): Promise<CommandResult> {
    await this.tools.check();
    return commandResult(Ok(undefined));
  }

  /**
   * Approves the install a proposal's card showed, by the digest of that plan, where installing has been tried. It answers
   * once the approval is saved; the install is queued, and its tasks are told how it ended.
   */
  @Command('toolProposals.approve')
  async approve(
    @CommandInput('toolProposals.approve')
    { proposalId, digest, approvedAt }: ParsedCommand<'toolProposals.approve'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.approve(proposalId, digest, approvedAt)));
  }

  /** *Use what's installed*: the answer for this task only; its agents are told to check for the tool. */
  @Command('toolProposals.skip')
  async skip(
    @CommandInput('toolProposals.skip') { proposalId }: ParsedCommand<'toolProposals.skip'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.skip(proposalId)));
  }

  /** *Decline*: no for the floor, until the user allows proposals of the tool again. */
  @Command('toolProposals.decline')
  async decline(
    @CommandInput('toolProposals.decline') { proposalId }: ParsedCommand<'toolProposals.decline'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.decline(proposalId)));
  }

  /** *Allow proposals again*: removes a decline from the floor. */
  @Command('tools.allowAgain')
  async allowAgain(
    @CommandInput('tools.allowAgain') { floorId, tool }: ParsedCommand<'tools.allowAgain'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.proposals.allowAgain(floorId, tool)));
  }
}
