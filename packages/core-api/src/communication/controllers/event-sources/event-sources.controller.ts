import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventIntake } from '../../../domain/services/event-intake/EventIntake';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesService } from '../../../domain/services/event-sources-service/EventSourcesService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

/** The event sources the user makes on a connection. Only the console's own key reaches these commands. */
@CommandsController()
export class EventSourcesController {
  constructor(
    private readonly sources: EventSourcesService,
    private readonly intake: EventIntake,
  ) {}

  /** The secret comes back here once, and nowhere after. */
  @Command('eventSources.create')
  async create(
    @CommandInput('eventSources.create') {
      connectorId,
      name,
      signing,
    }: ParsedCommand<'eventSources.create'>,
  ): Promise<CommandResult> {
    const [made, failure] = await this.sources.create(connectorId, name, signing === true);
    return commandResult(
      failure
        ? Fail(failure)
        : Ok({
            id: made.source.id,
            secret: made.secret,
            ...(made.signingKey ? { signingKey: made.signingKey } : {}),
          }),
    );
  }

  /** Signing on answers with a new signing key, once; off answers with nothing to keep. */
  @Command('eventSources.setSigning')
  async setSigning(
    @CommandInput('eventSources.setSigning') {
      sourceId,
      signing,
    }: ParsedCommand<'eventSources.setSigning'>,
  ): Promise<CommandResult> {
    const [changed, failure] = await this.sources.setSigning(sourceId, signing);
    return commandResult(
      failure
        ? Fail(failure)
        : Ok({
            id: changed.source.id,
            ...(changed.signingKey ? { signingKey: changed.signingKey } : {}),
          }),
    );
  }

  @Command('eventSources.newSecret')
  async newSecret(
    @CommandInput('eventSources.newSecret') { sourceId }: ParsedCommand<'eventSources.newSecret'>,
  ): Promise<CommandResult> {
    const [made, failure] = await this.sources.newSecret(sourceId);
    return commandResult(failure ? Fail(failure) : Ok({ id: made.source.id, secret: made.secret }));
  }

  @Command('eventSources.remove')
  async remove(
    @CommandInput('eventSources.remove') { sourceId }: ParsedCommand<'eventSources.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.sources.remove(sourceId));
  }

  /** The user lets a source that paused itself for flooding take events again. */
  @Command('eventSources.resume')
  async resume(
    @CommandInput('eventSources.resume') { sourceId }: ParsedCommand<'eventSources.resume'>,
  ): Promise<CommandResult> {
    const [, failure] = await this.sources.resume(sourceId);
    return commandResult(failure ? Fail(failure) : Ok(undefined));
  }

  /** What became of the source's last 100 events: metadata only, never the data. */
  @Command('eventSources.history')
  async history(
    @CommandInput('eventSources.history') { sourceId }: ParsedCommand<'eventSources.history'>,
  ): Promise<CommandResult> {
    const [lines, failure] = await this.sources.recent(sourceId);
    return commandResult(failure ? Fail(failure) : Ok({ lines }));
  }

  /** A test event goes in through the same intake as a sender's, so the user sees the path work. */
  @Command('eventSources.test')
  async test(
    @CommandInput('eventSources.test') { sourceId }: ParsedCommand<'eventSources.test'>,
  ): Promise<CommandResult> {
    const [source, failure] = await this.sources.get(sourceId);
    if (failure) return commandResult(Fail(failure));
    return commandResult(settled(await this.intake.sendTest(source)));
  }
}
