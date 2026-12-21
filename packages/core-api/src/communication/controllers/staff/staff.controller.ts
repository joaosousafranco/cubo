import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffService } from '../../../domain/services/staff-service/StaffService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Command('staff.hire')
  async hire(
    @CommandInput('staff.hire') input: ParsedCommand<'staff.hire'>,
  ): Promise<CommandResult> {
    return commandResult(await this.staff.hire(input));
  }

  @Command('staff.update')
  async update(
    @CommandInput('staff.update') { staffId, ...changes }: ParsedCommand<'staff.update'>,
  ): Promise<CommandResult> {
    return commandResult(await this.staff.update(staffId, changes));
  }

  @Command('staff.fire')
  async fire(
    @CommandInput('staff.fire') { staffId }: ParsedCommand<'staff.fire'>,
  ): Promise<CommandResult> {
    return commandResult(await this.staff.fire(staffId));
  }

  @Command('staff.fireLounge')
  async fireLounge(
    @CommandInput('staff.fireLounge') { staffIds }: ParsedCommand<'staff.fireLounge'>,
  ): Promise<CommandResult> {
    // An open tab of an earlier console may still ask: there is no lounge, so nobody is fired and everyone named stays.
    return commandResult(Ok({ fired: [], kept: [...new Set(staffIds)] }));
  }
}
