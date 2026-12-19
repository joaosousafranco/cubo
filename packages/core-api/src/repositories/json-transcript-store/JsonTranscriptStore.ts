import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../../domain/models/StorageFailure';
import type { StoredIds } from '../../domain/models/StoredIds';
import type { TranscriptStore } from '../../domain/ports/TranscriptStore';
import type { FloorDataFiles, FloorRecords } from '../floor-split-repository/FloorDataFiles';
import { JsonFile } from '../json-file/JsonFile';

/** Transcripts in a private JSON file each, kept in their floor's folder. */
export abstract class JsonTranscriptStore implements TranscriptStore, FloorRecords {
  private readonly files = new Map<string, Map<string, JsonFile>>();

  constructor(
    private readonly floorFiles: FloorDataFiles,
    private readonly ids: StoredIds,
  ) {
    floorFiles.register(this);
  }

  /** Where the transcript of `id` on the floor is kept; both are safe file names. */
  protected abstract pathOf(floorId: string, id: string): string;

  async load(
    floorId: string,
    id: string,
  ): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const [file, invalid] = this.fileOf(floorId, id);
    if (invalid) return Fail(invalid);
    const [content, failure] = await file.read();
    if (failure) return Fail(failure);
    return Ok(Array.isArray(content) ? content : []);
  }

  save(
    floorId: string,
    id: string,
    entries: readonly TranscriptEntry[],
  ): Promise<Result<void, StorageFailure>> {
    const [file, invalid] = this.fileOf(floorId, id);
    if (invalid) return Promise.resolve(Fail(invalid));
    // A late save into a floor closed meanwhile is dropped: the floor and its transcripts are gone.
    if (this.floorFiles.wasRemoved(floorId)) return Promise.resolve(Ok(undefined));
    this.cached(floorId).set(file.path, file);
    return file.write(entries);
  }

  /**
   * Removes the transcript in order with its writes: after the one in flight, so it cannot bring the file back, and
   * before one that comes later. The file stays known while that order matters, and is let go once nothing more runs on
   * it.
   */
  async remove(floorId: string, id: string): Promise<Result<void, StorageFailure>> {
    const [file, invalid] = this.fileOf(floorId, id);
    if (invalid) return Fail(invalid);
    const files = this.cached(floorId);
    files.set(file.path, file);
    const removed = await file.remove();
    if (!file.busy && files.get(file.path) === file) files.delete(file.path);
    return removed;
  }

  /** Lets go of a floor's files once their writes have finished. */
  async forgetFloor(floorId: string): Promise<void> {
    const files = [...(this.files.get(floorId)?.values() ?? [])];
    await Promise.all(files.map((file) => file.settled()));
    this.files.delete(floorId);
  }

  /** The transcript's file; the one already writing, so its writes stay in order. */
  private fileOf(floorId: string, id: string): Result<JsonFile, StorageFailure> {
    if (!this.ids.isSafe(floorId))
      return Fail(new StorageFailure(new Error(`"${floorId}" is not a valid floor id.`)));
    if (!this.ids.isSafe(id))
      return Fail(new StorageFailure(new Error(`"${id}" is not a valid transcript id.`)));
    const path = this.pathOf(floorId, id);
    return Ok(this.files.get(floorId)?.get(path) ?? new JsonFile(path));
  }

  private cached(floorId: string): Map<string, JsonFile> {
    let files = this.files.get(floorId);
    if (!files) {
      files = new Map();
      this.files.set(floorId, files);
    }
    return files;
  }
}
