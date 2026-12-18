import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../../../domain/services/playbook-library/PlaybookLibrary';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class PlaybooksController {
  constructor(private readonly playbooks: PlaybookLibrary) {}

  @Command('playbooks.add')
  async add(
    @CommandInput('playbooks.add') { text }: ParsedCommand<'playbooks.add'>,
  ): Promise<CommandResult> {
    const [playbook, failure] = await this.playbooks.add(text);
    return commandResult(failure ? Fail(failure) : Ok({ id: playbook.id }));
  }

  @Command('playbooks.update')
  async update(
    @CommandInput('playbooks.update') { playbookId, text }: ParsedCommand<'playbooks.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.playbooks.update(playbookId, text)));
  }

  @Command('playbooks.remove')
  async remove(
    @CommandInput('playbooks.remove') { playbookId }: ParsedCommand<'playbooks.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.playbooks.remove(playbookId));
  }
}
