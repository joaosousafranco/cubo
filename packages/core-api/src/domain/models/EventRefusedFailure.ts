import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why an event was refused: it is not shaped as an event, it nests or spreads too much, its id was already seen, or its signature is missing, old or wrong. */
export type EventRefusal = 'shape' | 'too-deep' | 'too-many-keys' | 'duplicate' | 'signature';

export class EventRefusedFailure extends Failure {
  constructor(public readonly reason: EventRefusal) {
    super();
  }
}
