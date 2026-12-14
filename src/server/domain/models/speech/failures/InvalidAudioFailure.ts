import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a recording was not taken: not 16 kHz mono 16-bit WAV, or longer than the office transcribes at once. */
export type InvalidAudioWhy = 'format' | 'long';

/** The recording is not one the office can transcribe. */
export class InvalidAudioFailure extends Failure {
  constructor(public readonly why: InvalidAudioWhy) {
    super();
  }
}
