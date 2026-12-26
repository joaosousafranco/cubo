import { Failure } from '@jsfsi-core/ts-crossplatform';

export class EventSourceNotFoundFailure extends Failure {
  constructor(public readonly sourceId: string) {
    super();
  }
}
