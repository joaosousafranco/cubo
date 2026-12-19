import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../../domain/models/StorageFailure';

/** Office data can hold secrets, such as a harness's API key: only the owner may read it. */
const PRIVATE_FILE = 0o600;
const PRIVATE_FOLDER = 0o700;

/**
 * One JSON file of the office's data: read whole, written whole through a temporary file so a crash never leaves half a
 * file, and writes that come while one runs coalesced into the latest value.
 */
export class JsonFile {
  /** What the file is to become next: a value to write, or gone. */
  private latest: { readonly remove: true } | { readonly remove: false; readonly value: unknown } =
    {
      remove: true,
    };
  private pending = false;
  private writing: Promise<Result<void, StorageFailure>> | undefined;
  private sequence = 0;

  constructor(readonly path: string) {}

  /** The file's content; undefined when there is no file. */
  async read(): Promise<Result<unknown, StorageFailure>> {
    try {
      return Ok(JSON.parse(await readFile(this.path, 'utf8')));
    } catch (error) {
      return this.isMissing(error) ? Ok(undefined) : Fail(new StorageFailure(error));
    }
  }

  write(value: unknown): Promise<Result<void, StorageFailure>> {
    return this.queue({ remove: false, value });
  }

  /** Whether a write or remove is running or waiting. */
  get busy(): boolean {
    return this.writing !== undefined;
  }

  /** Resolves once the write in flight, if any, has finished. */
  async settled(): Promise<void> {
    await this.writing;
  }

  /**
   * Removes the file once the write in flight is done, so that write cannot bring it back; a write that comes after
   * runs after the remove.
   */
  remove(): Promise<Result<void, StorageFailure>> {
    return this.queue({ remove: true });
  }

  /**
   * Writes and removes run one at a time, in order; the ones that come while one runs coalesce into the latest, and
   * every caller whose request was coalesced receives the result of that last step.
   */
  private queue(next: JsonFile['latest']): Promise<Result<void, StorageFailure>> {
    this.latest = next;
    this.pending = true;
    this.writing ??= this.drain();
    return this.writing;
  }

  private async drain(): Promise<Result<void, StorageFailure>> {
    let result: Result<void, StorageFailure> = Ok(undefined);
    while (this.pending) {
      this.pending = false;
      const next = this.latest;
      result = next.remove ? await this.removeNow() : await this.writeNow(next.value);
    }
    this.writing = undefined;
    return result;
  }

  private async removeNow(): Promise<Result<void, StorageFailure>> {
    try {
      await rm(this.path, { force: true });
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }

  private async writeNow(value: unknown): Promise<Result<void, StorageFailure>> {
    this.sequence += 1;
    const temporary = `${this.path}.${process.pid}.${this.sequence}.tmp`;
    try {
      await mkdir(dirname(this.path), { recursive: true, mode: PRIVATE_FOLDER });
      await writeFile(temporary, JSON.stringify(value, null, 2), {
        encoding: 'utf8',
        mode: PRIVATE_FILE,
      });
      await rename(temporary, this.path);
      return Ok(undefined);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      return Fail(new StorageFailure(error));
    }
  }

  private isMissing(error: unknown): boolean {
    return (
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    );
  }
}
