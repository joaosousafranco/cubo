import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { SafeParams } from '@jsfsi-core/ts-nestjs';
import { Controller, Get, NotFoundException } from '@nestjs/common';

import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../../../domain/services/tasks-service/TasksService';
import { failureView } from '../commands/commands.mappers';
import { TaskParams } from '../id-params.schema';

@Controller('api/tasks/:taskId/transcript')
export class TranscriptsController {
  constructor(private readonly tasks: TasksService) {}

  /** A transcript the office cannot read answers 404 like a missing one, as the console expects. */
  @Get()
  async transcript(
    @SafeParams(TaskParams) { taskId }: TaskParams,
  ): Promise<readonly TranscriptEntry[]> {
    const [entries, failure] = await this.tasks.transcript(taskId);
    if (isFailure(TaskNotFoundFailure)(failure)) throw new NotFoundException(failureView(failure));
    if (isFailure(StorageFailure)(failure)) throw new NotFoundException(failureView(failure));
    return entries;
  }
}
