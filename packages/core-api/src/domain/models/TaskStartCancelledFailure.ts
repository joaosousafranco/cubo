import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The user cancelled a task while the office was still starting it. */
export class TaskStartCancelledFailure extends Failure {
  constructor(public readonly startId: string) {
    super();
  }
}
