import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Workshops } from '../workshops/Workshops';

/** A task's, a floor chat's or a workshop's conversation, by its id: the window reads them all the same way. */
@Injectable()
export class Conversations {
  constructor(
    private readonly tasks: TasksService,
    private readonly chats: FloorChats,
    private readonly workshops: Workshops,
  ) {}

  async transcript(
    id: string,
  ): Promise<Result<readonly TranscriptEntry[], TaskNotFoundFailure | StorageFailure>> {
    const [entries, failure] = await this.tasks.transcript(id);
    if (!(failure instanceof TaskNotFoundFailure)) return failure ? Fail(failure) : Ok(entries);
    const [said, chatFailure] = await this.chats.transcript(id);
    if (chatFailure instanceof StorageFailure) return Fail(chatFailure);
    if (!chatFailure) return Ok(said);
    const [written, workshopFailure] = await this.workshops.transcript(id);
    if (workshopFailure instanceof StorageFailure) return Fail(workshopFailure);
    return workshopFailure ? Fail(failure) : Ok(written);
  }
}
