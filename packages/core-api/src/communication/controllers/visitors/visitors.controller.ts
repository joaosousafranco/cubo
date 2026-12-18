import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { VisitorsService } from '../../../domain/services/visitors-service/VisitorsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class VisitorsController {
  constructor(private readonly visitors: VisitorsService) {}

  @Command('visitors.look')
  async look(
    @CommandInput('visitors.look') { floorId, again }: ParsedCommand<'visitors.look'>,
  ): Promise<CommandResult> {
    return commandResult(await this.visitors.look(floorId, again));
  }

  @Command('visitors.moveIn')
  async moveIn(
    @CommandInput('visitors.moveIn') {
      floorId,
      sessionId,
      agentTypeId,
    }: ParsedCommand<'visitors.moveIn'>,
  ): Promise<CommandResult> {
    return commandResult(await this.visitors.moveIn(floorId, sessionId, agentTypeId));
  }
}
