import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';

import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { TranscriptStore } from '../../domain/ports/TranscriptStore';

/** Transcripts kept only while the office runs: for conversations that end with it, such as workshops. */
export class InMemoryTranscripts implements TranscriptStore {
  private readonly transcripts = new Map<string, readonly TranscriptEntry[]>();

  async load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    return Ok(this.transcripts.get(taskId) ?? []);
  }

  async save(taskId: string, entries: readonly TranscriptEntry[]): Promise<Result<void, StorageFailure>> {
    this.transcripts.set(taskId, entries);
    return Ok(undefined);
  }

  async remove(taskId: string): Promise<Result<void, StorageFailure>> {
    this.transcripts.delete(taskId);
    return Ok(undefined);
  }
}
