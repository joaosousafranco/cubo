import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSources } from '../../../domain/services/skill-sources/SkillSources';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class SkillSourcesController {
  constructor(private readonly skillSources: SkillSources) {}

  @Command('skillSources.add')
  async add(
    @CommandInput('skillSources.add') { kind, url, ...options }: ParsedCommand<'skillSources.add'>,
  ): Promise<CommandResult> {
    const [source, failure] = await this.skillSources.add(kind, url, options);
    return commandResult(failure ? Fail(failure) : Ok({ id: source.id }));
  }

  @Command('skillSources.remove')
  async remove(
    @CommandInput('skillSources.remove') { sourceId }: ParsedCommand<'skillSources.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.skillSources.remove(sourceId));
  }

  @Command('skillSources.update')
  async update(
    @CommandInput('skillSources.update') {
      sourceId,
      ...changes
    }: ParsedCommand<'skillSources.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.skillSources.update(sourceId, changes)));
  }

  /** One source syncs, or, without one, every source does and the answer counts them. */
  @Command('skillSources.sync')
  async sync(
    @CommandInput('skillSources.sync') { sourceId }: ParsedCommand<'skillSources.sync'>,
  ): Promise<CommandResult> {
    if (sourceId) return commandResult(await this.skillSources.sync(sourceId));
    return commandResult(Ok({ synced: (await this.skillSources.syncAll()).length }));
  }

  @Command('skillSources.browse')
  async browse(
    @CommandInput('skillSources.browse') { sourceId }: ParsedCommand<'skillSources.browse'>,
  ): Promise<CommandResult> {
    const [skills, failure] = await this.skillSources.browse(sourceId);
    return commandResult(failure ? Fail(failure) : Ok({ skills }));
  }

  @Command('skillSources.install')
  async install(
    @CommandInput('skillSources.install') { sourceId, ref }: ParsedCommand<'skillSources.install'>,
  ): Promise<CommandResult> {
    return commandResult(await this.skillSources.install(sourceId, ref));
  }
}
