import { Failure } from '@jsfsi-core/ts-crossplatform';

export class FloorChatNotFoundFailure extends Failure {
  constructor(public readonly chatId: string) {
    super();
  }
}
