import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A new folder's name that is empty, too long, "." or "..", or holds a character no disk allows in a name. */
export class InvalidFolderNameFailure extends Failure {
  constructor(public readonly folderName: string) {
    super();
  }
}
