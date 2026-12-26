import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesService } from '../../../domain/services/harnesses-service/HarnessesService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';
import { harnessAnswer } from './harnesses.mappers';

@CommandsController()
export class HarnessesController {
  constructor(private readonly harnesses: HarnessesService) {}

  @Command('harnesses.create')
  async create(
    @CommandInput('harnesses.create') input: ParsedCommand<'harnesses.create'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.create(input)));
  }

  @Command('harnesses.update')
  async update(
    @CommandInput('harnesses.update') { harnessId, ...input }: ParsedCommand<'harnesses.update'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.update(harnessId, input)));
  }

  @Command('harnesses.setEnvironment')
  async setEnvironment(
    @CommandInput('harnesses.setEnvironment') {
      harnessId,
      env,
    }: ParsedCommand<'harnesses.setEnvironment'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.setEnvironment(harnessId, env)));
  }

  @Command('harnesses.setTierMap')
  async setTierMap(
    @CommandInput('harnesses.setTierMap') {
      harnessId,
      tierMap,
    }: ParsedCommand<'harnesses.setTierMap'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.setTierMap(harnessId, tierMap)));
  }

  @Command('harnesses.setCompaction')
  async setCompaction(
    @CommandInput('harnesses.setCompaction') {
      harnessId,
      compaction,
    }: ParsedCommand<'harnesses.setCompaction'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.setCompaction(harnessId, compaction)));
  }

  @Command('harnesses.remove')
  async remove(
    @CommandInput('harnesses.remove') { harnessId }: ParsedCommand<'harnesses.remove'>,
  ): Promise<CommandResult> {
    return commandResult(await this.harnesses.remove(harnessId));
  }

  @Command('harnesses.probe')
  async probe(
    @CommandInput('harnesses.probe') { harnessId }: ParsedCommand<'harnesses.probe'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.probe(harnessId)));
  }

  @Command('harnesses.authenticate')
  async authenticate(
    @CommandInput('harnesses.authenticate') {
      harnessId,
      methodId,
    }: ParsedCommand<'harnesses.authenticate'>,
  ): Promise<CommandResult> {
    return commandResult(harnessAnswer(await this.harnesses.authenticate(harnessId, methodId)));
  }

  @Command('harnesses.signIns')
  async signIns(): Promise<CommandResult> {
    return commandResult(await this.harnesses.signIns());
  }

  /** One harness signs out, or, without one, every harness does. */
  @Command('harnesses.signOut')
  async signOut(
    @CommandInput('harnesses.signOut') { harnessId }: ParsedCommand<'harnesses.signOut'>,
  ): Promise<CommandResult> {
    if (!harnessId) return commandResult(await this.harnesses.signOutEverywhere());
    const [, failure] = await this.harnesses.signOut(harnessId);
    return commandResult(failure ? Fail(failure) : Ok({ signedOut: [harnessId], failed: [] }));
  }
}
