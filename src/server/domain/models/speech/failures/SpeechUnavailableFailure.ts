import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The speech model could not be fetched, loaded or run. */
export class SpeechUnavailableFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
