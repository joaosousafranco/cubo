import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { SpeechUnavailableFailure } from '../models/SpeechUnavailableFailure';

/** A speech-to-text model that runs on this computer: fetched once, then loaded for each start of the office. */
export abstract class SpeechModel {
  /** Fetches the model the first time and loads it; later calls find it loaded. */
  abstract load(): Promise<Result<void, SpeechUnavailableFailure>>;
  /** The words in 16 kHz mono samples, in `language` when given (an ISO 639-1 code), else in the one it hears. */
  abstract transcribe(
    samples: Float32Array,
    language?: string,
  ): Promise<Result<string, SpeechUnavailableFailure>>;
}
