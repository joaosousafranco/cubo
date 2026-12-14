import { Failure } from '@jsfsi-core/ts-crossplatform';

export class StorageFailure extends Failure {
  constructor(public readonly error: unknown) {
    super();
  }
}
