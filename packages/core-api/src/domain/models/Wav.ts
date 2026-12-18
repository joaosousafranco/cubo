import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { InvalidAudioFailure } from './InvalidAudioFailure';

/** The rate the speech model hears at; recordings arrive already at it. */
export const SPEECH_RATE = 16000;

/** The longest recording transcribed at once, in seconds. */
export const MAX_SPEECH_SECONDS = 120;

/** Reads the samples of a WAV recording. */
@Injectable()
export class Wav {
  private ascii(bytes: Uint8Array, at: number) {
    return String.fromCharCode(...bytes.subarray(at, at + 4));
  }

  /**
   * The samples of a WAV file as numbers between −1 and 1: 16-bit PCM, one channel, at 16 kHz, and no longer than two
   * minutes. Chunks other than `fmt ` and `data` are skipped.
   */
  samplesFromWav(bytes: Uint8Array): Result<Float32Array, InvalidAudioFailure> {
    if (bytes.length < 12 || this.ascii(bytes, 0) !== 'RIFF' || this.ascii(bytes, 8) !== 'WAVE') {
      return Fail(new InvalidAudioFailure('format'));
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let format = false;
    for (let at = 12; at + 8 <= bytes.length; ) {
      const id = this.ascii(bytes, at);
      const size = view.getUint32(at + 4, true);
      const body = at + 8;
      if (id === 'fmt ' && size >= 16) {
        const pcm = view.getUint16(body, true) === 1;
        const mono = view.getUint16(body + 2, true) === 1;
        const rate = view.getUint32(body + 4, true) === SPEECH_RATE;
        const bits = view.getUint16(body + 14, true) === 16;
        format = pcm && mono && rate && bits;
        if (!format) return Fail(new InvalidAudioFailure('format'));
      }
      if (id === 'data' && format) {
        const count = Math.floor(Math.min(size, bytes.length - body) / 2);
        if (count > SPEECH_RATE * MAX_SPEECH_SECONDS) return Fail(new InvalidAudioFailure('long'));
        const samples = new Float32Array(count);
        for (let index = 0; index < count; index += 1)
          samples[index] = view.getInt16(body + index * 2, true) / 32768;
        return Ok(samples);
      }
      at = body + size + (size % 2);
    }
    return Fail(new InvalidAudioFailure('format'));
  }
}
