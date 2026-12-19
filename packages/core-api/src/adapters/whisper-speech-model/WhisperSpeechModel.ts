import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { SpeechUnavailableFailure } from '../../domain/models/SpeechUnavailableFailure';
import type { SpeechModel } from '../../domain/ports/Speech';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type Transcriber, WhisperModelLoader } from '../whisper-model-loader/WhisperModelLoader';

/** The speech model on this computer: Whisper, fetched once into the office's data folder and run on the CPU. */
@Injectable()
export class WhisperSpeechModel implements SpeechModel {
  private loading: Promise<Transcriber> | undefined;
  private readonly cacheDir: string;

  constructor(
    folder: OfficeDataFolder,
    private readonly loader: WhisperModelLoader,
  ) {
    this.cacheDir = folder.globalPath('models');
  }

  async load(): Promise<Result<void, SpeechUnavailableFailure>> {
    const [, failure] = await this.transcriber();
    return failure ? Fail(failure) : Ok(undefined);
  }

  async transcribe(
    samples: Float32Array,
    language?: string,
  ): Promise<Result<string, SpeechUnavailableFailure>> {
    const [transcribe, failure] = await this.transcriber();
    if (failure) return Fail(failure);
    return transcribe(samples, language).then(
      (text) => Ok(text),
      (error: unknown) => Fail(new SpeechUnavailableFailure(this.reasonOf(error))),
    );
  }

  private async transcriber(): Promise<Result<Transcriber, SpeechUnavailableFailure>> {
    this.loading ??= this.loader.load(this.cacheDir);
    return this.loading.then(
      (transcriber) => Ok(transcriber),
      (error: unknown) => {
        // A failed fetch is tried again with the next recording.
        this.loading = undefined;
        return Fail(new SpeechUnavailableFailure(this.reasonOf(error)));
      },
    );
  }

  private reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
