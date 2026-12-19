import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { FileNotFoundFailure } from '../models/FileNotFoundFailure';
import type { ScriptPlace } from '../models/KeptScript';
import type { StorageFailure } from '../models/StorageFailure';

/** The files of kept scripts, in the office's data folder: a floor's in its own folder, the global ones apart. */
export abstract class KeptScriptFiles {
  /** The full path of a script's file. */
  abstract pathOf(place: ScriptPlace, file: string): string;
  /** Writes a script's file, making its folder when it is not there yet. */
  abstract write(
    place: ScriptPlace,
    file: string,
    text: string,
  ): Promise<Result<void, StorageFailure>>;
  abstract read(
    place: ScriptPlace,
    file: string,
  ): Promise<Result<string, StorageFailure | FileNotFoundFailure>>;
  /** Moves a script's file to another place or name. */
  abstract move(
    from: ScriptPlace,
    fromFile: string,
    to: ScriptPlace,
    toFile: string,
  ): Promise<Result<void, StorageFailure>>;
  /** Removes a script's file; one already gone is fine. */
  abstract remove(place: ScriptPlace, file: string): Promise<Result<void, StorageFailure>>;
  abstract exists(place: ScriptPlace, file: string): Promise<boolean>;
  /** Removes everything a floor keeps in its folder. */
  abstract removeFloor(floorId: string): Promise<Result<void, StorageFailure>>;
}
