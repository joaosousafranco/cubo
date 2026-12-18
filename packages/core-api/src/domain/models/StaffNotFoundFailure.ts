import { Failure } from '@jsfsi-core/ts-crossplatform';

export class StaffNotFoundFailure extends Failure {
  constructor(public readonly staffId: string) {
    super();
  }
}
