import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRunner } from '../../../domain/services/playbook-runner/PlaybookRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskFresh } from '../../../domain/services/task-fresh/TaskFresh';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type Asker, TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRewind } from '../../../domain/services/task-rewind/TaskRewind';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type TaskStart, TasksService } from '../../../domain/services/tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TemporaryStaff } from '../../../domain/services/temporary-staff/TemporaryStaff';
import { FromConsole } from '../../middlewares/console-key/from-console.decorator';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';
import { staffingCheckView, taskStartView } from './tasks.mappers';

@CommandsController()
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly temporaryStaff: TemporaryStaff,
    private readonly repeats: TaskRepeats,
    private readonly review: ReviewDesk,
    private readonly playbookRuns: PlaybookRunner,
    private readonly rewinds: TaskRewind,
    private readonly fresh: TaskFresh,
  ) {}

  private asker(fromConsole: boolean): Asker {
    return fromConsole ? 'user' : 'agent';
  }

  /**
   * A task for skills only gets a type written for it, which leaves with it (and at once, when it cannot start). The type
   * is held until the task is created, so no sweep takes it away first.
   */
  @Command('tasks.create')
  async create(
    @CommandInput('tasks.create') input: ParsedCommand<'tasks.create'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    if (input.target.kind !== 'skills') {
      const [start, failure] = await this.tasks.create({ ...input, target: input.target });
      if (failure) return commandResult(Fail(failure));
      this.markedIf(!fromConsole, start);
      return commandResult(Ok(taskStartView(start)));
    }
    const [type, typeFailure] = await this.temporaryStaff.typeFor(input.target.skillIds);
    if (typeFailure) return commandResult(Fail(typeFailure));
    const [start, failure] = await this.tasks
      .create({ ...input, target: { kind: 'agentType', agentTypeId: type.id } })
      .finally(() => this.temporaryStaff.release(type.id));
    if (!failure) {
      this.markedIf(!fromConsole, start);
      return commandResult(Ok(taskStartView(start)));
    }
    await this.temporaryStaff.sweep();
    return commandResult(Fail(failure));
  }

  /** Marks each task a request that did not come from the paired console started or sent its first message to. */
  private markedIf(unpaired: boolean, start: TaskStart): void {
    if (!unpaired) return;
    for (const { task } of [start, ...start.also]) this.tasks.markNotFromConsole(task.id);
  }

  @Command('tasks.check')
  async check(
    @CommandInput('tasks.check') { floorId, target, hireName }: ParsedCommand<'tasks.check'>,
  ): Promise<CommandResult> {
    const [result, failure] = await this.tasks.check(floorId, target, hireName);
    return commandResult(failure ? Fail(failure) : Ok(staffingCheckView(result)));
  }

  @Command('tasks.cancelStart')
  async cancelStart(
    @CommandInput('tasks.cancelStart') { startId }: ParsedCommand<'tasks.cancelStart'>,
  ): Promise<CommandResult> {
    return commandResult(Ok(this.tasks.cancelStart(startId)));
  }

  @Command('tasks.send')
  async send(
    @CommandInput('tasks.send') { taskId, text, attachments }: ParsedCommand<'tasks.send'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    if (!fromConsole) this.tasks.markNotFromConsole(taskId);
    return commandResult(
      await this.tasks.byYou(taskId, () => this.tasks.send(taskId, text, attachments)),
    );
  }

  @Command('tasks.unqueue')
  async unqueue(
    @CommandInput('tasks.unqueue') { taskId, index, text }: ParsedCommand<'tasks.unqueue'>,
  ): Promise<CommandResult> {
    return commandResult(
      await this.tasks.byYou(taskId, async () => this.tasks.unqueue(taskId, index, text)),
    );
  }

  @Command('tasks.answer')
  async answer(
    @CommandInput('tasks.answer') { taskId, cardId, optionId, note }: ParsedCommand<'tasks.answer'>,
  ): Promise<CommandResult> {
    return commandResult(
      await this.tasks.byYou(taskId, async () => this.tasks.answer(taskId, cardId, optionId, note)),
    );
  }

  @Command('tasks.stop')
  async stop(
    @CommandInput('tasks.stop') { taskId }: ParsedCommand<'tasks.stop'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.stop(taskId));
  }

  @Command('tasks.repeatPause')
  async repeatPause(
    @CommandInput('tasks.repeatPause') { taskId, paused }: ParsedCommand<'tasks.repeatPause'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    return commandResult(settled(this.repeats.pause(taskId, paused, this.asker(fromConsole))));
  }

  @Command('tasks.repeatStop')
  async repeatStop(
    @CommandInput('tasks.repeatStop') { taskId }: ParsedCommand<'tasks.repeatStop'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    return commandResult(settled(this.repeats.stop(taskId, this.asker(fromConsole))));
  }

  @Command('tasks.repeatRunNow')
  async repeatRunNow(
    @CommandInput('tasks.repeatRunNow') { taskId }: ParsedCommand<'tasks.repeatRunNow'>,
  ): Promise<CommandResult> {
    return commandResult(await this.repeats.runNow(taskId));
  }

  @Command('tasks.interrupt')
  async interrupt(
    @CommandInput('tasks.interrupt') { taskId }: ParsedCommand<'tasks.interrupt'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.byYou(taskId, () => this.tasks.interrupt(taskId)));
  }

  @Command('tasks.steer')
  async steer(
    @CommandInput('tasks.steer') { taskId, text, attachments }: ParsedCommand<'tasks.steer'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    if (!fromConsole) this.tasks.markNotFromConsole(taskId);
    return commandResult(
      await this.tasks.byYou(taskId, () => this.tasks.steer(taskId, text, attachments)),
    );
  }

  @Command('tasks.startFresh')
  async startFresh(
    @CommandInput('tasks.startFresh') { taskId }: ParsedCommand<'tasks.startFresh'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.byYou(taskId, () => this.fresh.startFresh(taskId)));
  }

  @Command('tasks.restart')
  async restart(
    @CommandInput('tasks.restart') { taskId }: ParsedCommand<'tasks.restart'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.restart(taskId));
  }

  @Command('tasks.prioritise')
  async prioritise(
    @CommandInput('tasks.prioritise') { taskId }: ParsedCommand<'tasks.prioritise'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.prioritise(taskId));
  }

  @Command('tasks.ship')
  async ship(
    @CommandInput('tasks.ship')
    { taskId, way, picks, specPicks, commit }: ParsedCommand<'tasks.ship'>,
  ): Promise<CommandResult> {
    return commandResult(
      await this.swept(this.review.ship(taskId, way, picks, specPicks, commit === true)),
    );
  }

  @Command('tasks.keep')
  async keep(
    @CommandInput('tasks.keep') { taskId, commit }: ParsedCommand<'tasks.keep'>,
  ): Promise<CommandResult> {
    return commandResult(await this.swept(this.review.keep(taskId, commit === true)));
  }

  @Command('tasks.playbookMoveOn')
  async playbookMoveOn(
    @CommandInput('tasks.playbookMoveOn') { taskId }: ParsedCommand<'tasks.playbookMoveOn'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.byYou(taskId, () => this.playbookRuns.moveOn(taskId)));
  }

  @Command('tasks.playbookSendBack')
  async playbookSendBack(
    @CommandInput('tasks.playbookSendBack') { taskId }: ParsedCommand<'tasks.playbookSendBack'>,
  ): Promise<CommandResult> {
    return commandResult(
      await this.tasks.byYou(taskId, () => this.playbookRuns.sendBack(taskId), true),
    );
  }

  @Command('tasks.drop')
  async drop(
    @CommandInput('tasks.drop') { taskId }: ParsedCommand<'tasks.drop'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    const [, held] = this.repeats.mayEnd(taskId, this.asker(fromConsole));
    if (held) return commandResult(Fail(held));
    return commandResult(await this.swept(this.review.drop(taskId)));
  }

  @Command('tasks.keepAttempt')
  async keepAttempt(
    @CommandInput('tasks.keepAttempt') { taskId }: ParsedCommand<'tasks.keepAttempt'>,
  ): Promise<CommandResult> {
    return commandResult(await this.swept(this.review.keepAttempt(taskId)));
  }

  @Command('tasks.rewindPreview')
  async rewindPreview(
    @CommandInput('tasks.rewindPreview') { taskId, entryId }: ParsedCommand<'tasks.rewindPreview'>,
  ): Promise<CommandResult> {
    return commandResult(await this.rewinds.preview(taskId, entryId));
  }

  @Command('tasks.rewind')
  async rewind(
    @CommandInput('tasks.rewind') { taskId, entryId }: ParsedCommand<'tasks.rewind'>,
  ): Promise<CommandResult> {
    return commandResult(
      await this.tasks.byYou(taskId, () => this.rewinds.rewind(taskId, entryId)),
    );
  }

  @Command('tasks.close')
  async close(
    @CommandInput('tasks.close') { taskId }: ParsedCommand<'tasks.close'>,
    @FromConsole() fromConsole: boolean,
  ): Promise<CommandResult> {
    const [, held] = this.repeats.mayEnd(taskId, this.asker(fromConsole));
    if (held) return commandResult(Fail(held));
    return commandResult(await this.swept(this.tasks.close(taskId)));
  }

  @Command('tasks.setRunMode')
  async setRunMode(
    @CommandInput('tasks.setRunMode') { taskId, runMode }: ParsedCommand<'tasks.setRunMode'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.setRunMode(taskId, runMode));
  }

  @Command('tasks.setFinishOnItsOwn')
  async setFinishOnItsOwn(
    @CommandInput('tasks.setFinishOnItsOwn') {
      taskId,
      on,
    }: ParsedCommand<'tasks.setFinishOnItsOwn'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.setFinishOnItsOwn(taskId, on));
  }

  @Command('tasks.setModel')
  async setModel(
    @CommandInput('tasks.setModel') { taskId, modelId }: ParsedCommand<'tasks.setModel'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.setModel(taskId, modelId));
  }

  @Command('tasks.setEffort')
  async setEffort(
    @CommandInput('tasks.setEffort') { taskId, effortId }: ParsedCommand<'tasks.setEffort'>,
  ): Promise<CommandResult> {
    return commandResult(await this.tasks.setEffort(taskId, effortId));
  }

  /** A task the review ended closes: temporary people it no longer needs go. */
  private async swept<T, F extends Failure>(result: Promise<Result<T, F>>): Promise<Result<T, F>> {
    const ended = await result;
    await this.temporaryStaff.sweep();
    return ended;
  }
}
