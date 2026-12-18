import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../../../domain/services/notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../../../domain/services/tasks-service/TasksService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult, settled } from '../commands/commands.mappers';

@CommandsController()
export class NotebookController {
  constructor(
    private readonly notebook: NotebookService,
    private readonly tasks: TasksService,
  ) {}

  @Command('notebook.add')
  async add(
    @CommandInput('notebook.add') { floorId, ...entry }: ParsedCommand<'notebook.add'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.notebook.add(floorId, entry)));
  }

  @Command('notebook.update')
  async update(
    @CommandInput('notebook.update') { entryId, ...entry }: ParsedCommand<'notebook.update'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.notebook.update(entryId, entry)));
  }

  @Command('notebook.keep')
  async keep(
    @CommandInput('notebook.keep') { entryId }: ParsedCommand<'notebook.keep'>,
  ): Promise<CommandResult> {
    return commandResult(settled(await this.notebook.keep(entryId)));
  }

  @Command('notebook.drop')
  async drop(
    @CommandInput('notebook.drop') { entryId }: ParsedCommand<'notebook.drop'>,
  ): Promise<CommandResult> {
    return commandResult(await this.notebook.drop(entryId));
  }

  /** The floor's notebook becomes the brief of a task anyone may pick up. */
  @Command('notebook.export')
  async export(
    @CommandInput('notebook.export') { floorId }: ParsedCommand<'notebook.export'>,
  ): Promise<CommandResult> {
    const [brief, empty] = this.notebook.exportBrief(floorId);
    if (empty) return commandResult(Fail(empty));
    const [start, failure] = await this.tasks.create({
      floorId,
      prompt: brief,
      target: { kind: 'auto' },
      maySplit: false,
    });
    return commandResult(failure ? Fail(failure) : Ok({ taskId: start.task.id }));
  }
}
