import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The user asked to resume a source that is not paused: nothing is done. */
export class EventSourceNotPausedFailure extends Failure {
  constructor(public readonly sourceId: string) {
    super();
  }
}
