import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../../../domain/services/permission-desk/PermissionDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../../../domain/services/rules-service/RulesService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class RulesController {
  constructor(
    private readonly rules: RulesService,
    private readonly desk: PermissionDesk,
  ) {}

  @Command('rules.add')
  async add(@CommandInput('rules.add') input: ParsedCommand<'rules.add'>): Promise<CommandResult> {
    const [rule, failure] = await this.rules.add(input);
    return commandResult(failure ? Fail(failure) : Ok({ id: rule.id }));
  }

  @Command('rules.update')
  async update(
    @CommandInput('rules.update') { ruleId, ...changes }: ParsedCommand<'rules.update'>,
  ): Promise<CommandResult> {
    return commandResult(await this.rules.update(ruleId, changes));
  }

  @Command('rules.allowCard')
  async allowCard(
    @CommandInput('rules.allowCard') { taskId, cardId, title }: ParsedCommand<'rules.allowCard'>,
  ): Promise<CommandResult> {
    return commandResult(await this.desk.allowForGood(taskId, cardId, title));
  }

  @Command('rules.accept')
  async accept(
    @CommandInput('rules.accept') { ruleId }: ParsedCommand<'rules.accept'>,
  ): Promise<CommandResult> {
    return commandResult(await this.rules.accept(ruleId));
  }

  @Command('rules.remove')
  async remove(
    @CommandInput('rules.remove') { ruleId }: ParsedCommand<'rules.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.rules.remove(ruleId));
  }
}
