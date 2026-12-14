import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The office may not make a folder inside this one. */
export class FolderNotWritableFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
