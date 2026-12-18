import { join } from 'node:path';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../../domain/models/StorageFailure';
import type { TranscriptStore } from '../../domain/ports/TranscriptStore';
import { JsonFile } from '../json-file/JsonFile';

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** Transcripts in a private JSON file each, in one folder. */
export class JsonTranscriptStore implements TranscriptStore {
  private readonly files = new Map<string, JsonFile>();

  constructor(private readonly directory: string) {}

  async load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const [file, invalid] = this.fileOf(taskId);
    if (invalid) return Fail(invalid);
    const [content, failure] = await file.read();
    if (failure) return Fail(failure);
    return Ok(Array.isArray(content) ? content : []);
  }

  save(taskId: string, entries: readonly TranscriptEntry[]): Promise<Result<void, StorageFailure>> {
    const [file, invalid] = this.fileOf(taskId);
    if (invalid) return Promise.resolve(Fail(invalid));
    this.files.set(file.path, file);
    return file.write(entries);
  }

  remove(taskId: string): Promise<Result<void, StorageFailure>> {
    const [file, invalid] = this.fileOf(taskId);
    if (invalid) return Promise.resolve(Fail(invalid));
    this.files.delete(file.path);
    return file.remove();
  }

  /** The task's file; the one already writing, so its writes stay in order. */
  private fileOf(taskId: string): Result<JsonFile, StorageFailure> {
    if (!SAFE_ID.test(taskId))
      return Fail(new StorageFailure(new Error(`"${taskId}" is not a valid task id.`)));
    const path = join(this.directory, `${taskId}.json`);
    return Ok(this.files.get(path) ?? new JsonFile(path));
  }
}
