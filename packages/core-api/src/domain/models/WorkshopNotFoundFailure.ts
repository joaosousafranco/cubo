import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The workshop is gone: it was saved or closed. */
export class WorkshopNotFoundFailure extends Failure {
  constructor(public readonly workshopId: string) {
    super();
  }
}
