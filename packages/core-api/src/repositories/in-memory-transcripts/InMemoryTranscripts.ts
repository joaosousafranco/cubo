import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { WorkshopTranscriptStore } from '../../domain/ports/WorkshopTranscriptStore';

/** Transcripts kept only while the office runs: for conversations that end with it, such as workshops. */
@Injectable()
export class InMemoryTranscripts implements WorkshopTranscriptStore {
  private readonly transcripts = new Map<string, readonly TranscriptEntry[]>();

  async load(
    _floorId: string,
    taskId: string,
  ): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    return Ok(this.transcripts.get(taskId) ?? []);
  }

  async save(
    _floorId: string,
    taskId: string,
    entries: readonly TranscriptEntry[],
  ): Promise<Result<void, StorageFailure>> {
    this.transcripts.set(taskId, entries);
    return Ok(undefined);
  }

  async remove(_floorId: string, taskId: string): Promise<Result<void, StorageFailure>> {
    this.transcripts.delete(taskId);
    return Ok(undefined);
  }
}
