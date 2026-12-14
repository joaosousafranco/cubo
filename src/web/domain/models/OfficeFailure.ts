import { Failure } from '@jsfsi-core/ts-crossplatform';

import type { FailureView } from '#shared/contract/Commands';

/** Something the office refused or could not do, as the server described it. */
export class OfficeFailure extends Failure {
  constructor(public readonly view: FailureView) {
    super();
  }
}
