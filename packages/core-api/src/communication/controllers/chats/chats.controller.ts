import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../../../domain/services/floor-chats/FloorChats';
import { FromConsole } from '../../middlewares/console-key/from-console.decorator';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class ChatsController {
  constructor(private readonly chats: FloorChats) {}

  @Command('chats.start')
  async start(
    @CommandInput('chats.start') { floorId, text, staffId }: ParsedCommand<'chats.start'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    const [chat, failure] = await this.chats.start(floorId, text, staffId);
    if (failure) return commandResult(Fail(failure));
    if (!fromConsole) this.chats.markNotFromConsole(chat.id);
    return commandResult(Ok({ id: chat.id }));
  }

  @Command('chats.send')
  async send(
    @CommandInput('chats.send') { chatId, text }: ParsedCommand<'chats.send'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    if (!fromConsole) this.chats.markNotFromConsole(chatId);
    return commandResult(await this.chats.send(chatId, text));
  }

  @Command('chats.stop')
  async stop(
    @CommandInput('chats.stop') { chatId }: ParsedCommand<'chats.stop'>,
  ): Promise<CommandResult> {
    return commandResult(await this.chats.stop(chatId));
  }

  @Command('chats.delete')
  async delete(
    @CommandInput('chats.delete') { chatId }: ParsedCommand<'chats.delete'>,
  ): Promise<CommandResult> {
    return commandResult(await this.chats.delete(chatId));
  }
}
