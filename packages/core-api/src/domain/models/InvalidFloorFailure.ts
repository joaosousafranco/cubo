import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidFloorFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
