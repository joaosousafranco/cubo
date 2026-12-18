import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Something is at that path already: a new file, folder or name would take its place. */
export class FileExistsFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
