import { Failure } from '@jsfsi-core/ts-crossplatform';

export class FloorNotFoundFailure extends Failure {
  constructor(public readonly floorId: string) {
    super();
  }
}
