import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a link's code did not pair a console: never seen, past its time, already swapped, or too many tries. */
export type PairingFailureReason = 'unknown' | 'expired' | 'used' | 'too-many';

export class PairingFailure extends Failure {
  constructor(public readonly reason: PairingFailureReason) {
    super();
  }
}
