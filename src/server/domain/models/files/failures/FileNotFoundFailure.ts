import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Nothing of the kind asked for at that path in the workspace. */
export class FileNotFoundFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
