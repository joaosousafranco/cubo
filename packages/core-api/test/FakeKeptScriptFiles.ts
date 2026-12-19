import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { FileNotFoundFailure } from '../src/domain/models/FileNotFoundFailure';
import type { ScriptPlace } from '../src/domain/models/KeptScript';
import type { StorageFailure } from '../src/domain/models/StorageFailure';
import type { KeptScriptFiles } from '../src/domain/ports/KeptScriptFiles';

/** Kept script files in memory, keyed by their full path; a test can make the next write fail. */
export class FakeKeptScriptFiles implements KeptScriptFiles {
  readonly files = new Map<string, string>();
  private writeFailure: StorageFailure | undefined;

  failWrites(failure: StorageFailure): void {
    this.writeFailure = failure;
  }

  pathOf(place: ScriptPlace, file: string): string {
    return place.scope === 'global'
      ? `/data/global/scripts/${file}`
      : `/data/floors/${place.floorId}/scripts/${file}`;
  }

  async write(
    place: ScriptPlace,
    file: string,
    text: string,
  ): Promise<Result<void, StorageFailure>> {
    if (this.writeFailure) return Fail(this.writeFailure);
    this.files.set(this.pathOf(place, file), text);
    return Ok(undefined);
  }

  async read(
    place: ScriptPlace,
    file: string,
  ): Promise<Result<string, StorageFailure | FileNotFoundFailure>> {
    const path = this.pathOf(place, file);
    const text = this.files.get(path);
    return text === undefined ? Fail(new FileNotFoundFailure(path)) : Ok(text);
  }

  async move(
    from: ScriptPlace,
    fromFile: string,
    to: ScriptPlace,
    toFile: string,
  ): Promise<Result<void, StorageFailure>> {
    if (this.writeFailure) return Fail(this.writeFailure);
    const path = this.pathOf(from, fromFile);
    const text = this.files.get(path) ?? '';
    this.files.delete(path);
    this.files.set(this.pathOf(to, toFile), text);
    return Ok(undefined);
  }

  async remove(place: ScriptPlace, file: string): Promise<Result<void, StorageFailure>> {
    this.files.delete(this.pathOf(place, file));
    return Ok(undefined);
  }

  async exists(place: ScriptPlace, file: string): Promise<boolean> {
    return this.files.has(this.pathOf(place, file));
  }

  async removeFloor(floorId: string): Promise<Result<void, StorageFailure>> {
    for (const path of [...this.files.keys()]) {
      if (path.startsWith(`/data/floors/${floorId}/`)) this.files.delete(path);
    }
    return Ok(undefined);
  }
}
