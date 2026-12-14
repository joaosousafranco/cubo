import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The chat is still answering the last message: stop it, or wait for the answer. */
export class FloorChatBusyFailure extends Failure {
  constructor(public readonly chatId: string) {
    super();
  }
}
