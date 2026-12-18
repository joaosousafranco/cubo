import { Failure } from '@jsfsi-core/ts-crossplatform';

export class TaskNotFoundFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
