import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../../../domain/services/spec-service/SpecService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class SpecController {
  constructor(private readonly spec: SpecService) {}

  @Command('spec.addCapability')
  async addCapability(
    @CommandInput('spec.addCapability')
    { floorId, ...capability }: ParsedCommand<'spec.addCapability'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.addCapability(floorId, capability));
  }

  @Command('spec.updateCapability')
  async updateCapability(
    @CommandInput('spec.updateCapability')
    { capabilityId, ...changes }: ParsedCommand<'spec.updateCapability'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.updateCapability(capabilityId, changes));
  }

  @Command('spec.removeCapability')
  async removeCapability(
    @CommandInput('spec.removeCapability') { capabilityId }: ParsedCommand<'spec.removeCapability'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.removeCapability(capabilityId));
  }

  @Command('spec.keep')
  async keep(
    @CommandInput('spec.keep') { capabilityId }: ParsedCommand<'spec.keep'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.keep(capabilityId));
  }

  @Command('spec.addRequirement')
  async addRequirement(
    @CommandInput('spec.addRequirement')
    { capabilityId, ...requirement }: ParsedCommand<'spec.addRequirement'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.addRequirement(capabilityId, requirement));
  }

  @Command('spec.updateRequirement')
  async updateRequirement(
    @CommandInput('spec.updateRequirement')
    { capabilityId, requirementId, ...changes }: ParsedCommand<'spec.updateRequirement'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.updateRequirement(capabilityId, requirementId, changes));
  }

  @Command('spec.removeRequirement')
  async removeRequirement(
    @CommandInput('spec.removeRequirement')
    { capabilityId, requirementId }: ParsedCommand<'spec.removeRequirement'>,
  ): Promise<CommandResult> {
    return commandResult(await this.spec.removeRequirement(capabilityId, requirementId));
  }
}
