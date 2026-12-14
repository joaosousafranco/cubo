import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';

import type { FloorChatNotFoundFailure } from '../domain/models/floor/failures/FloorChatNotFoundFailure';
import { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import { TaskNotFoundFailure } from '../domain/models/task/failures/TaskNotFoundFailure';
import type { WorkshopNotFoundFailure } from '../domain/models/workshop/failures/WorkshopNotFoundFailure';

type TranscriptReader<F extends Failure> = { transcript(id: string): Promise<Result<readonly TranscriptEntry[], F>> };

/** A task's, a floor chat's or a workshop's conversation, by its id: the window reads them all the same way. */
export class Conversations {
  constructor(
    private readonly tasks: TranscriptReader<TaskNotFoundFailure | StorageFailure>,
    private readonly chats: TranscriptReader<FloorChatNotFoundFailure | StorageFailure>,
    private readonly workshops?: TranscriptReader<WorkshopNotFoundFailure | StorageFailure>,
  ) {}

  async transcript(id: string): Promise<Result<readonly TranscriptEntry[], TaskNotFoundFailure | StorageFailure>> {
    const [entries, failure] = await this.tasks.transcript(id);
    if (!(failure instanceof TaskNotFoundFailure)) return failure ? Fail(failure) : Ok(entries);
    const [said, chatFailure] = await this.chats.transcript(id);
    if (chatFailure instanceof StorageFailure) return Fail(chatFailure);
    if (!chatFailure) return Ok(said);
    if (!this.workshops) return Fail(failure);
    const [written, workshopFailure] = await this.workshops.transcript(id);
    if (workshopFailure instanceof StorageFailure) return Fail(workshopFailure);
    return workshopFailure ? Fail(failure) : Ok(written);
  }
}
