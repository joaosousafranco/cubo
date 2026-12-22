import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A queued message was taken back after it had gone: the queue held something else at that place. */
export class MessageAlreadySentFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
