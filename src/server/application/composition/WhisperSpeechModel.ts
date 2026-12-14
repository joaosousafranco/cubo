import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { SpeechUnavailableFailure } from '../../domain/models/speech/failures/SpeechUnavailableFailure';
import type { SpeechModel } from '../../domain/ports/Speech';

/** Whisper base, multilingual, as ONNX: about 80 MB quantised, fetched once into the office's data folder. */
const MODEL = 'onnx-community/whisper-base';

type Transcriber = (samples: Float32Array, language?: string) => Promise<string>;

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The speech model on this computer: the transformers library runs Whisper on the CPU, with no service involved. */
export class WhisperSpeechModel implements SpeechModel {
  private loading: Promise<Transcriber> | undefined;

  constructor(private readonly dataDir: string) {}

  async load(): Promise<Result<void, SpeechUnavailableFailure>> {
    const [, failure] = await this.transcriber();
    return failure ? Fail(failure) : Ok(undefined);
  }

  async transcribe(samples: Float32Array, language?: string): Promise<Result<string, SpeechUnavailableFailure>> {
    const [transcribe, failure] = await this.transcriber();
    if (failure) return Fail(failure);
    return transcribe(samples, language).then(
      (text) => Ok(text),
      (error: unknown) => Fail(new SpeechUnavailableFailure(reasonOf(error))),
    );
  }

  private async transcriber(): Promise<Result<Transcriber, SpeechUnavailableFailure>> {
    this.loading ??= this.open();
    return this.loading.then(
      (transcriber) => Ok(transcriber),
      (error: unknown) => {
        // A failed fetch is tried again with the next recording.
        this.loading = undefined;
        return Fail(new SpeechUnavailableFailure(reasonOf(error)));
      },
    );
  }

  private async open(): Promise<Transcriber> {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.cacheDir = join(this.dataDir, 'models');
    env.allowLocalModels = false;
    const recognise = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
    return async (samples, language) => {
      const output = await recognise(samples, { task: 'transcribe', ...(language ? { language } : {}) });
      return output.text;
    };
  }
}
