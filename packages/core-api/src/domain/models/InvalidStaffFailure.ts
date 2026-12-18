import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidStaffFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
