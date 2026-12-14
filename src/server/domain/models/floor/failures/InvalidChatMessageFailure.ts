import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidChatMessageFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
