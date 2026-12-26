import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why an event was refused: it is not shaped as an event, it nests or spreads too much, or its id was already seen. */
export type EventRefusal = 'shape' | 'too-deep' | 'too-many-keys' | 'duplicate';

export class EventRefusedFailure extends Failure {
  constructor(public readonly reason: EventRefusal) {
    super();
  }
}
