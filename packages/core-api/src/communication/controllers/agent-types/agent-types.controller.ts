import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../../../domain/services/agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibraryService } from '../../../domain/services/floor-library-service/FloorLibraryService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderSkills } from '../../../domain/services/folder-skills/FolderSkills';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class AgentTypesController {
  constructor(
    private readonly agentTypes: AgentTypesService,
    private readonly floorLibrary: FloorLibraryService,
    private readonly folderSkills: FolderSkills,
  ) {}

  @Command('agentTypes.create')
  async create(
    @CommandInput('agentTypes.create') { floorId, ...input }: ParsedCommand<'agentTypes.create'>,
  ): Promise<CommandResult> {
    return commandResult(await this.agentTypes.create(input, floorId));
  }

  @Command('agentTypes.update')
  async update(
    @CommandInput('agentTypes.update') {
      agentTypeId,
      ...input
    }: ParsedCommand<'agentTypes.update'>,
  ): Promise<CommandResult> {
    return commandResult(await this.agentTypes.update(agentTypeId, input));
  }

  @Command('agentTypes.setModel')
  async setModel(
    @CommandInput('agentTypes.setModel') {
      agentTypeId,
      model,
    }: ParsedCommand<'agentTypes.setModel'>,
  ): Promise<CommandResult> {
    return commandResult(await this.agentTypes.setModel(agentTypeId, model));
  }

  /** With a floor, the type goes from that floor's library; without, from the office's. */
  @Command('agentTypes.remove')
  async remove(
    @CommandInput('agentTypes.remove') { agentTypeId, floorId }: ParsedCommand<'agentTypes.remove'>,
  ): Promise<CommandResult> {
    return commandResult(
      floorId
        ? await this.floorLibrary.removeType(agentTypeId, floorId)
        : await this.agentTypes.remove(agentTypeId),
    );
  }

  @Command('agentTypes.saveManifest')
  async saveManifest(
    @CommandInput('agentTypes.saveManifest') {
      text,
      agentTypeId,
      floorId,
    }: ParsedCommand<'agentTypes.saveManifest'>,
  ): Promise<CommandResult> {
    const [saved, failure] = await this.agentTypes.saveManifest(text, agentTypeId, floorId);
    return commandResult(failure ? Fail(failure) : Ok({ id: saved.id }));
  }

  @Command('agentTypes.copy')
  async copy(
    @CommandInput('agentTypes.copy') { agentTypeId, floorId }: ParsedCommand<'agentTypes.copy'>,
  ): Promise<CommandResult> {
    const [copy, failure] = await this.floorLibrary.copyType(agentTypeId, floorId);
    return commandResult(failure ? Fail(failure) : Ok({ id: copy.id }));
  }

  @Command('agentTypes.folder')
  async folder(
    @CommandInput('agentTypes.folder') { floorId }: ParsedCommand<'agentTypes.folder'>,
  ): Promise<CommandResult> {
    const [agentTypes, failure] = await this.folderSkills.agentTypes(floorId);
    return commandResult(failure ? Fail(failure) : Ok({ agentTypes }));
  }
}
