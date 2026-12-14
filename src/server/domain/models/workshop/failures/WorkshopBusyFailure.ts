import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The workshop's agent is still answering: stop it, or wait for the answer. */
export class WorkshopBusyFailure extends Failure {
  constructor(public readonly workshopId: string) {
    super();
  }
}
