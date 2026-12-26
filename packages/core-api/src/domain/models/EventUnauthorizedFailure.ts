import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The secret is missing or wrong, or there is no such source: the sender is told the same either way. */
export class EventUnauthorizedFailure extends Failure {}
