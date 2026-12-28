import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { PERSON_RUN_MARK } from '@cubo/contract/kernel/Apps';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsService } from '../../../domain/services/apps-service/AppsService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class AppsController {
  constructor(private readonly apps: AppsService) {}

  @Command('apps.create')
  async create(
    @CommandInput('apps.create') { floorId, request, global }: ParsedCommand<'apps.create'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.create(floorId, request, global));
  }

  @Command('apps.change')
  async change(
    @CommandInput('apps.change') { appId, request }: ParsedCommand<'apps.change'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.change(appId, request));
  }

  /** What installing the folder would add, without its page: the preview shows the app's name and commands. */
  @Command('apps.inspect')
  async inspect(
    @CommandInput('apps.inspect') { folder }: ParsedCommand<'apps.inspect'>,
  ): Promise<CommandResult> {
    const [read, failure] = await this.apps.inspect(folder);
    if (failure) return commandResult(Fail(failure));
    const { pageHtml: _page, ...preview } = read;
    return commandResult(Ok(preview));
  }

  @Command('apps.install')
  async install(
    @CommandInput('apps.install') {
      floorId,
      folder,
      grants,
      global,
    }: ParsedCommand<'apps.install'>,
  ): Promise<CommandResult> {
    const [app, failure] = await this.apps.install(floorId, folder, grants, global);
    return commandResult(failure ? Fail(failure) : Ok({ id: app.id }));
  }

  @Command('apps.reinstall')
  async reinstall(
    @CommandInput('apps.reinstall') { appId }: ParsedCommand<'apps.reinstall'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.apps.reinstall(appId)));
  }

  @Command('apps.grant')
  async grant(
    @CommandInput('apps.grant') { appId, grants }: ParsedCommand<'apps.grant'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.apps.grant(appId, grants)));
  }

  @Command('apps.remove')
  async remove(
    @CommandInput('apps.remove') { appId }: ParsedCommand<'apps.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.remove(appId));
  }

  @Command('apps.setGlobal')
  async setGlobal(
    @CommandInput('apps.setGlobal') { appId, global }: ParsedCommand<'apps.setGlobal'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.apps.setGlobal(appId, global)));
  }

  @Command('apps.setOnWall')
  async setOnWall(
    @CommandInput('apps.setOnWall') { appId, floorId, onWall }: ParsedCommand<'apps.setOnWall'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.apps.setOnWall(appId, floorId, onWall)));
  }

  @Command('apps.copy')
  async copy(
    @CommandInput('apps.copy') { appId, floorId }: ParsedCommand<'apps.copy'>,
  ): Promise<CommandResult> {
    const [app, failure] = await this.apps.copy(appId, floorId);
    return commandResult(failure ? Fail(failure) : Ok({ id: app.id }));
  }

  /** Only a run the console marked as the person's click is theirs; any other has the limits read, as a page's run. */
  @Command('apps.run')
  async run(
    @CommandInput('apps.run') { appId, command, floorId, input, mark }: ParsedCommand<'apps.run'>,
  ): Promise<CommandResult> {
    const by = mark === PERSON_RUN_MARK ? 'you' : 'page';
    return commandResult(await this.apps.run(appId, command, by, floorId, input));
  }

  @Command('apps.ask')
  async ask(
    @CommandInput('apps.ask') { appId, request, floorId }: ParsedCommand<'apps.ask'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.ask(appId, request, floorId));
  }

  @Command('apps.page')
  async page(
    @CommandInput('apps.page') { appId }: ParsedCommand<'apps.page'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.page(appId));
  }

  @Command('apps.state')
  async state(
    @CommandInput('apps.state') { appId, floorId }: ParsedCommand<'apps.state'>,
  ): Promise<CommandResult> {
    return commandResult(await this.apps.state(appId, floorId));
  }
}
