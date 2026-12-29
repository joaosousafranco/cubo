import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Workshops } from '../../../domain/services/workshops/Workshops';
import { FromConsole } from '../../middlewares/console-key/from-console.decorator';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class WorkshopsController {
  constructor(private readonly workshops: Workshops) {}

  @Command('workshops.start')
  async start(
    @CommandInput('workshops.start') {
      kind,
      text,
      floorId,
      targetId,
      preferences,
    }: ParsedCommand<'workshops.start'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    const [workshop, failure] = await this.workshops.start(kind, text, {
      ...(floorId ? { floorId } : {}),
      ...(targetId ? { targetId } : {}),
      ...(preferences ? { preferences } : {}),
    });
    if (failure) return commandResult(Fail(failure));
    if (!fromConsole) this.workshops.markNotFromConsole(workshop.id);
    return commandResult(Ok({ id: workshop.id }));
  }

  @Command('workshops.send')
  async send(
    @CommandInput('workshops.send') { workshopId, text }: ParsedCommand<'workshops.send'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    if (!fromConsole) this.workshops.markNotFromConsole(workshopId);
    return commandResult(await this.workshops.send(workshopId, text));
  }

  @Command('workshops.stop')
  async stop(
    @CommandInput('workshops.stop') { workshopId }: ParsedCommand<'workshops.stop'>,
  ): Promise<CommandResult> {
    return commandResult(await this.workshops.stop(workshopId));
  }

  @Command('workshops.answer')
  async answer(
    @CommandInput('workshops.answer') {
      workshopId,
      cardId,
      optionId,
    }: ParsedCommand<'workshops.answer'>,
  ): Promise<CommandResult> {
    return commandResult(await this.workshops.answer(workshopId, cardId, optionId));
  }

  @Command('workshops.save')
  async save(
    @CommandInput('workshops.save') { workshopId, secrets }: ParsedCommand<'workshops.save'>,
  ): Promise<CommandResult> {
    return commandResult(await this.workshops.save(workshopId, secrets));
  }

  @Command('workshops.close')
  async close(
    @CommandInput('workshops.close') { workshopId }: ParsedCommand<'workshops.close'>,
  ): Promise<CommandResult> {
    return commandResult(await this.workshops.close(workshopId));
  }
}
