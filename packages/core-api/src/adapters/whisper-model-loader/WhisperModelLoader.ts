import { Injectable } from '@nestjs/common';

/** Whisper base, multilingual, as ONNX: about 80 MB quantised, fetched once into the cache folder. */
export const WHISPER_MODEL = 'onnx-community/whisper-base';

/** Speech in, its words out: samples at 16 kHz, in the language given or the one it hears. */
export type Transcriber = (samples: Float32Array, language?: string) => Promise<string>;

/** Loads Whisper through the transformers library, which runs it on the CPU with no service involved. */
@Injectable()
export class WhisperModelLoader {
  /** The model, fetched into `cacheDir` the first time and read from there after. */
  async load(cacheDir: string): Promise<Transcriber> {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.cacheDir = cacheDir;
    env.allowLocalModels = false;
    const recognise = await pipeline('automatic-speech-recognition', WHISPER_MODEL, {
      dtype: 'q8',
    });
    return async (samples, language) => {
      const output = await recognise(samples, {
        task: 'transcribe',
        ...(language ? { language } : {}),
      });
      return output.text;
    };
  }
}
