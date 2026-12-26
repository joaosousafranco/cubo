import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../../../domain/services/floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorInterview } from '../../../domain/services/floor-interview/FloorInterview';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsService } from '../../../domain/services/floors-service/FloorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../../../domain/services/rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRunner } from '../../../domain/services/task-runner/TaskRunner';
import { FromConsole } from '../../middlewares/console-key/from-console.decorator';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class FloorsController {
  constructor(
    private readonly floors: FloorsService,
    private readonly director: FloorDirector,
    private readonly interview: FloorInterview,
    private readonly runner: TaskRunner,
    private readonly terminals: FloorTerminals,
    private readonly browsers: FloorBrowsers,
    private readonly chats: FloorChats,
    private readonly rules: RulesService,
    private readonly repeats: TaskRepeats,
  ) {}

  @Command('floors.open')
  async open(
    @CommandInput('floors.open') { path, name }: ParsedCommand<'floors.open'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.open(path, name));
  }

  @Command('floors.rename')
  async rename(
    @CommandInput('floors.rename') { floorId, name }: ParsedCommand<'floors.rename'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.rename(floorId, name));
  }

  @Command('floors.move')
  async move(
    @CommandInput('floors.move') { floorId, to }: ParsedCommand<'floors.move'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.move(floorId, to));
  }

  /** Lets go of what else works in the floor's folder (shells, browsers, chats, its rules) before it goes. */
  @Command('floors.close')
  async close(
    @CommandInput('floors.close') { floorId, deleteFolder }: ParsedCommand<'floors.close'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    const [, held] = this.repeats.mayCloseFloor(floorId, fromConsole ? 'user' : 'agent');
    if (held) return commandResult(Fail(held));
    return commandResult(
      await this.floors.close(floorId, deleteFolder ?? false, async () => {
        this.terminals.closeFloor(floorId);
        await this.browsers.closeFloor(floorId);
        await this.chats.closeFloor(floorId);
        this.rules.closeFloor(floorId);
      }),
    );
  }

  @Command('floors.setStaffing')
  async setStaffing(
    @CommandInput('floors.setStaffing') { floorId, autoHire }: ParsedCommand<'floors.setStaffing'>,
  ): Promise<CommandResult> {
    // An open tab of an earlier console may still send `release` and `releaseAfterHours`: they no longer do anything.
    return commandResult(
      await this.floors.setStaffing(floorId, autoHire === undefined ? {} : { autoHire }),
    );
  }

  @Command('floors.setLibraryInProject')
  async setLibraryInProject(
    @CommandInput('floors.setLibraryInProject') {
      floorId,
      on,
    }: ParsedCommand<'floors.setLibraryInProject'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.setLibraryInProject(floorId, on));
  }

  @Command('floors.setAutonomy')
  async setAutonomy(
    @CommandInput('floors.setAutonomy') {
      floorId,
      ...changes
    }: ParsedCommand<'floors.setAutonomy'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.setAutonomy(floorId, changes));
  }

  @Command('floors.setTypeDial')
  async setTypeDial(
    @CommandInput('floors.setTypeDial') {
      floorId,
      agentTypeId,
      preset,
    }: ParsedCommand<'floors.setTypeDial'>,
  ): Promise<CommandResult> {
    return commandResult(await this.floors.setTypeDial(floorId, agentTypeId, preset));
  }

  /** The floor's director is hired, never seated from the staff, and stays until fired. */
  @Command('floors.hireLead')
  async hireLead(
    @CommandInput('floors.hireLead') { floorId }: ParsedCommand<'floors.hireLead'>,
  ): Promise<CommandResult> {
    return commandResult(await this.director.hire(floorId));
  }

  @Command('floors.interview')
  async readInterview(
    @CommandInput('floors.interview') { floorId }: ParsedCommand<'floors.interview'>,
  ): Promise<CommandResult> {
    return commandResult(await this.interview.read(floorId));
  }

  @Command('floors.proposeTeam')
  async proposeTeam(
    @CommandInput('floors.proposeTeam') {
      floorId,
      found,
      answers,
    }: ParsedCommand<'floors.proposeTeam'>,
  ): Promise<CommandResult> {
    return commandResult(await this.interview.propose(floorId, found, answers));
  }

  /** The team set up, the runner picks up the work it can start. */
  @Command('floors.setUp')
  async setUp(
    @CommandInput('floors.setUp') { floorId, team, found }: ParsedCommand<'floors.setUp'>,
  ): Promise<CommandResult> {
    const result = await this.interview.setUp(floorId, team, found);
    this.runner.pump();
    return commandResult(result);
  }

  @Command('floors.skipInterview')
  async skipInterview(
    @CommandInput('floors.skipInterview') { floorId, found }: ParsedCommand<'floors.skipInterview'>,
  ): Promise<CommandResult> {
    return commandResult(await this.interview.skip(floorId, found));
  }
}
