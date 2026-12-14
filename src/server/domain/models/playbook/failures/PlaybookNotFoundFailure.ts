import { Failure } from '@jsfsi-core/ts-crossplatform';

export class PlaybookNotFoundFailure extends Failure {
  constructor(public readonly playbookId: string) {
    super();
  }
}
