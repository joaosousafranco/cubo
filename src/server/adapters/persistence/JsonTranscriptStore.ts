import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { TranscriptStore } from '../../domain/ports/TranscriptStore';
import { JsonFileWriter, readJson, removeFile } from './JsonFile';

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export class JsonTranscriptStore implements TranscriptStore {
  private readonly writers = new Map<string, JsonFileWriter>();

  constructor(private readonly directory: string) {}

  async load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const [path, invalid] = this.pathOf(taskId);
    if (invalid) return Fail(invalid);
    const [content, failure] = await readJson(path);
    if (failure) return Fail(failure);
    return Ok(Array.isArray(content) ? content : []);
  }

  save(taskId: string, entries: readonly TranscriptEntry[]): Promise<Result<void, StorageFailure>> {
    const [path, invalid] = this.pathOf(taskId);
    if (invalid) return Promise.resolve(Fail(invalid));
    const writer = this.writers.get(path) ?? new JsonFileWriter(path);
    this.writers.set(path, writer);
    return writer.write(entries);
  }

  remove(taskId: string): Promise<Result<void, StorageFailure>> {
    const [path, invalid] = this.pathOf(taskId);
    if (invalid) return Promise.resolve(Fail(invalid));
    this.writers.delete(path);
    return removeFile(path);
  }

  private pathOf(taskId: string): Result<string, StorageFailure> {
    return SAFE_ID.test(taskId)
      ? Ok(join(this.directory, `${taskId}.json`))
      : Fail(new StorageFailure(new Error(`"${taskId}" is not a valid task id.`)));
  }
}
