import { Failure } from '@jsfsi-core/ts-crossplatform';

export class FloorAlreadyOpenFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
