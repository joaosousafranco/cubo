import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Too many requests for now; the sender may try again after this many seconds. */
export class EventTooManyFailure extends Failure {
  constructor(public readonly retryAfterSeconds: number) {
    super();
  }
}
