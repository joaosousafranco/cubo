import { Failure } from '@jsfsi-core/ts-crossplatform';

export class DepartmentHasStaffFailure extends Failure {
  constructor(public readonly departmentId: string) {
    super();
  }
}
