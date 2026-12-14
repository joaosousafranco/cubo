import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidDepartmentNameFailure extends Failure {
  constructor(public readonly departmentName: string) {
    super();
  }
}
