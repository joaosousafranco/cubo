import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The task is not one of the floor's lead tasks: gone, on another floor, a sub-task, closed, or the director's own. */
export class NotALeadTaskFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
