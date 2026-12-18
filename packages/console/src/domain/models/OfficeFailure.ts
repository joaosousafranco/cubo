import type { FailureView } from '@cubo/contract/contract/Commands';
import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Something the office refused or could not do, as the server described it. */
export class OfficeFailure extends Failure {
  constructor(public readonly view: FailureView) {
    super();
  }
}
