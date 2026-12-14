import { Failure } from '@jsfsi-core/ts-crossplatform';

export class FolderNotFoundFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
