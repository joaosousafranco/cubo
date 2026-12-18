import { Failure } from '@jsfsi-core/ts-crossplatform';

export class DepartmentNameTakenFailure extends Failure {
  constructor(public readonly departmentName: string) {
    super();
  }
}
