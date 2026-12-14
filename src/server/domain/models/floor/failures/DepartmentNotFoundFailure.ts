import { Failure } from '@jsfsi-core/ts-crossplatform';

export class DepartmentNotFoundFailure extends Failure {
  constructor(public readonly departmentId: string) {
    super();
  }
}
