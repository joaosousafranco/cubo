import { Failure } from '@jsfsi-core/ts-crossplatform';

export class NoPendingPermissionFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
