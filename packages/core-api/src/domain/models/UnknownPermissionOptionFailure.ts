import { Failure } from '@jsfsi-core/ts-crossplatform';

export class UnknownPermissionOptionFailure extends Failure {
  constructor(public readonly optionId: string) {
    super();
  }
}
