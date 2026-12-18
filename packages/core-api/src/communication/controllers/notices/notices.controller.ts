import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NoticeBoard } from '../../../domain/services/notice-board/NoticeBoard';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class NoticesController {
  constructor(private readonly notices: NoticeBoard) {}

  @Command('notices.markRead')
  async markRead(
    @CommandInput('notices.markRead') { ids }: ParsedCommand<'notices.markRead'>,
  ): Promise<CommandResult> {
    this.notices.markRead(ids);
    return commandResult(Ok(undefined));
  }

  @Command('notices.markAllRead')
  async markAllRead(): Promise<CommandResult> {
    this.notices.markAllRead();
    return commandResult(Ok(undefined));
  }

  @Command('notices.clearRead')
  async clearRead(): Promise<CommandResult> {
    this.notices.clearRead();
    return commandResult(Ok(undefined));
  }
}
