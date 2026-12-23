import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FilesService } from '../../../domain/services/files-service/FilesService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Command('files.open')
  async open(
    @CommandInput('files.open') { floorId, workspaceId, path }: ParsedCommand<'files.open'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.open(floorId, workspaceId, path));
  }

  @Command('files.create')
  async create(
    @CommandInput('files.create') {
      floorId,
      workspaceId,
      path,
      kind,
    }: ParsedCommand<'files.create'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.create(floorId, workspaceId, path, kind));
  }

  @Command('files.write')
  async write(
    @CommandInput('files.write') { floorId, workspaceId, path, text }: ParsedCommand<'files.write'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.write(floorId, workspaceId, path, text));
  }

  @Command('files.rename')
  async rename(
    @CommandInput('files.rename') { floorId, workspaceId, path, to }: ParsedCommand<'files.rename'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.move(floorId, workspaceId, path, to));
  }

  @Command('files.remove')
  async remove(
    @CommandInput('files.remove') { floorId, workspaceId, path }: ParsedCommand<'files.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.remove(floorId, workspaceId, path));
  }

  @Command('files.commit')
  async commit(
    @CommandInput('files.commit') {
      floorId,
      workspaceId,
      paths,
      message,
    }: ParsedCommand<'files.commit'>,
  ): Promise<CommandResult> {
    return commandResult(await this.files.commit(floorId, workspaceId, paths, message));
  }
}
