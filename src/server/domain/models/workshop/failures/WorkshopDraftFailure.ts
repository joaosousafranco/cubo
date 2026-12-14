import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The workshop's draft cannot be saved: nothing is written yet. */
export class WorkshopDraftFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
