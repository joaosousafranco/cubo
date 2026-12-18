import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A path that is not a plain path inside the workspace: absolute, climbing out with "..", or leading out through a link. */
export class InvalidPathFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
