import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A file of an app's folder that cannot be read; the message says why. */
export class AppFolderFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
