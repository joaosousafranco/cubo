import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidTaskTransitionFailure extends Failure {
  constructor(
    public readonly taskId: string,
    public readonly status: string,
    public readonly action: string,
  ) {
    super();
  }
}
