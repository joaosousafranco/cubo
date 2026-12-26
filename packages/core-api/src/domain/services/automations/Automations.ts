import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';

import { InvalidEventSourceFailure } from '../../models/InvalidEventSourceFailure';
import type { RepeatInput } from '../../models/Repeat';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesService } from '../event-sources-service/EventSourcesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../task-repeats/TaskRepeats';
import { TasksService, type TaskTarget } from '../tasks-service/TasksService';

/** An automation the user sets up: a task on a floor that does its instruction once now, then on its trigger. */
export type NewAutomation = {
  readonly floorId: string;
  readonly target: TaskTarget;
  readonly runMode?: RunMode;
  readonly repeat: RepeatInput;
};

/**
 * Automations the user starts from the Tasks page, rather than an agent deciding to repeat its own task: the office checks
 * the automation first, starts its task with the instruction as its brief, and repeats it from the end of that first turn.
 */
@Injectable()
export class Automations {
  constructor(
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly repeats: TaskRepeats,
    private readonly eventSources: EventSourcesService,
  ) {}

  async create(input: NewAutomation): Promise<Result<Task, Failure>> {
    const [, invalid] = this.repeats.validate(input.repeat);
    if (invalid) return Fail(invalid);
    const [, unknownSource] = await this.checkSource(input.repeat);
    if (unknownSource) return Fail(unknownSource);
    const [started, failure] = await this.tasks.create({
      floorId: input.floorId,
      prompt: input.repeat.instruction.trim(),
      target: input.target,
      ...(input.runMode ? { runMode: input.runMode } : {}),
      maySplit: false,
    });
    if (failure) return Fail(failure);
    const [scheduled, refused] = this.repeats.schedule(started.task.id, input.repeat);
    return refused ? Fail(refused) : Ok(scheduled);
  }

  /** The user changed an automation: an event trigger must name a source that exists. */
  async update(taskId: string, input: RepeatInput): Promise<Result<Task, Failure>> {
    const [, unknownSource] = await this.checkSource(input);
    if (unknownSource) return Fail(unknownSource);
    return this.repeats.edit(taskId, input);
  }

  private async checkSource(input: RepeatInput): Promise<Result<void, InvalidEventSourceFailure>> {
    if (!input.onEvent || (await this.eventSources.exists(input.onEvent.sourceId)))
      return Ok(undefined);
    return Fail(new InvalidEventSourceFailure('Choose an event source that exists.'));
  }
}
