import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { InvalidAudioFailure } from '../../models/speech/failures/InvalidAudioFailure';
import type { SpeechUnavailableFailure } from '../../models/speech/failures/SpeechUnavailableFailure';
import { samplesFromWav } from '../../models/speech/Wav';
import type { SpeechModel } from '../../ports/Speech';

/** Speech to text for the composers, on this computer: nothing recorded leaves it. */
export class SpeechService {
  constructor(private readonly model: SpeechModel) {}

  /** Fetches and loads the model ahead of the first recording, so the first words come back quickly. */
  prepare(): Promise<Result<void, SpeechUnavailableFailure>> {
    return this.model.load();
  }

  /** The words in a recording (16 kHz mono 16-bit WAV, base64), in `language` when given. */
  async transcribe(
    audio: string,
    language?: string,
  ): Promise<Result<{ readonly text: string }, InvalidAudioFailure | SpeechUnavailableFailure>> {
    const [samples, invalid] = samplesFromWav(Buffer.from(audio, 'base64'));
    if (invalid) return Fail(invalid);
    if (samples.length === 0) return Ok({ text: '' });
    const [, unavailable] = await this.model.load();
    if (unavailable) return Fail(unavailable);
    const [text, failure] = await this.model.transcribe(samples, language);
    if (failure) return Fail(failure);
    return Ok({ text: text.trim() });
  }
}
