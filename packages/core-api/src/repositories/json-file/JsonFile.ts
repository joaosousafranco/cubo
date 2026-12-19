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
  private latest: unknown;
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
    this.latest = value;
    this.pending = true;
    this.writing ??= this.drain();
    return this.writing;
  }

  /** Resolves once the write in flight, if any, has finished. */
  async settled(): Promise<void> {
    await this.writing;
  }

  async remove(): Promise<Result<void, StorageFailure>> {
    try {
      await rm(this.path, { force: true });
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }

  private async drain(): Promise<Result<void, StorageFailure>> {
    let result: Result<void, StorageFailure> = Ok(undefined);
    while (this.pending) {
      this.pending = false;
      result = await this.writeNow(this.latest);
    }
    this.writing = undefined;
    return result;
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
