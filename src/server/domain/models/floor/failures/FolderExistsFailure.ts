import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Something is already at the path a new folder would take. */
export class FolderExistsFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
