import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidTaskFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
