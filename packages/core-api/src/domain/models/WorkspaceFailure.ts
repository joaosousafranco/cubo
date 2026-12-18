import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Git or the file system refused to prepare or tidy a task's folder. */
export class WorkspaceFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
