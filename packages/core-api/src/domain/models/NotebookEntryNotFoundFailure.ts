import { Failure } from '@jsfsi-core/ts-crossplatform';

export class NotebookEntryNotFoundFailure extends Failure {
  constructor(public readonly entryId: string) {
    super();
  }
}
