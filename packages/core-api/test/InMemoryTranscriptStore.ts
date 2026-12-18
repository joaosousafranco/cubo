import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../src/domain/models/StorageFailure';
import type { TranscriptStore } from '../src/domain/ports/TranscriptStore';

export class InMemoryTranscriptStore implements TranscriptStore {
  readonly transcripts = new Map<string, readonly TranscriptEntry[]>();

  async load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    return Ok(this.transcripts.get(taskId) ?? []);
  }

  async save(
    taskId: string,
    entries: readonly TranscriptEntry[],
  ): Promise<Result<void, StorageFailure>> {
    this.transcripts.set(taskId, entries);
    return Ok(undefined);
  }

  async remove(taskId: string): Promise<Result<void, StorageFailure>> {
    this.transcripts.delete(taskId);
    return Ok(undefined);
  }
}
