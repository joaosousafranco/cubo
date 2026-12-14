import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Only the person at the floor's head desk may watch over its leads. */
export class NotFloorDirectorFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
