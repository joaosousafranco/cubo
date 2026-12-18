import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class BrowserController {
  constructor(private readonly browsers: FloorBrowsers) {}

  @Command('browser.open')
  async open(
    @CommandInput('browser.open') { floorId, url }: ParsedCommand<'browser.open'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.start(floorId, { kind: 'you' }, url));
  }

  @Command('browser.navigate')
  async navigate(
    @CommandInput('browser.navigate') { tabId, url }: ParsedCommand<'browser.navigate'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.navigate(tabId, url));
  }

  @Command('browser.back')
  async back(
    @CommandInput('browser.back') { tabId }: ParsedCommand<'browser.back'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.back(tabId));
  }

  @Command('browser.forward')
  async forward(
    @CommandInput('browser.forward') { tabId }: ParsedCommand<'browser.forward'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.forward(tabId));
  }

  @Command('browser.reload')
  async reload(
    @CommandInput('browser.reload') { tabId }: ParsedCommand<'browser.reload'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.reload(tabId));
  }

  @Command('browser.close')
  async close(
    @CommandInput('browser.close') { tabId }: ParsedCommand<'browser.close'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.close(tabId));
  }

  @Command('browser.input')
  async input(
    @CommandInput('browser.input') { tabId, input }: ParsedCommand<'browser.input'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.input(tabId, input));
  }

  @Command('browser.watch')
  async watch(
    @CommandInput('browser.watch') { tabId, width, height }: ParsedCommand<'browser.watch'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.watch(tabId, width, height));
  }

  @Command('browser.unwatch')
  async unwatch(
    @CommandInput('browser.unwatch') { tabId }: ParsedCommand<'browser.unwatch'>,
  ): Promise<CommandResult> {
    return commandResult(await this.browsers.unwatch(tabId));
  }
}
