import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsService } from '../../../domain/services/connectors-service/ConnectorsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class ConnectorsController {
  constructor(private readonly connectors: ConnectorsService) {}

  @Command('connectors.add')
  async add(
    @CommandInput('connectors.add') { secret, ...input }: ParsedCommand<'connectors.add'>,
  ): Promise<CommandResult> {
    const [connector, failure] = await this.connectors.add(input, secret);
    return commandResult(failure ? Fail(failure) : Ok({ id: connector.id }));
  }

  /** `agentTypeIds: null` gives the connector back to every type; left out, the types it has stay. */
  @Command('connectors.update')
  async update(
    @CommandInput('connectors.update') {
      connectorId,
      agentTypeIds,
      ...changes
    }: ParsedCommand<'connectors.update'>,
  ): Promise<CommandResult> {
    const update =
      agentTypeIds === undefined
        ? changes
        : { ...changes, agentTypeIds: agentTypeIds ?? undefined };
    return commandResult(settled(await this.connectors.update(connectorId, update)));
  }

  @Command('connectors.signIn')
  async signIn(
    @CommandInput('connectors.signIn') { connectorId, secret }: ParsedCommand<'connectors.signIn'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.connectors.signIn(connectorId, secret)));
  }

  @Command('connectors.refresh')
  async refresh(
    @CommandInput('connectors.refresh') { connectorId }: ParsedCommand<'connectors.refresh'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.connectors.refresh(connectorId)));
  }

  @Command('connectors.remove')
  async remove(
    @CommandInput('connectors.remove') { connectorId }: ParsedCommand<'connectors.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.connectors.remove(connectorId));
  }
}
