import { TestModels } from '../../../test/TestModels';
import { aWav } from '../../../test/wav';
import { InvalidAudioFailure } from './InvalidAudioFailure';
import { MAX_SPEECH_SECONDS, SPEECH_RATE } from './Wav';

const models = new TestModels();

describe('Wav', () => {
  describe('samplesFromWav', () => {
    it('reads 16 kHz mono 16-bit samples as numbers between −1 and 1, skipping other chunks', () => {
      // Arrange
      const wav = aWav([0, 16384, -32768], { before: [new Uint8Array(3)] });

      // Act
      const [samples] = models.wav.samplesFromWav(wav);

      // Assert
      expect(Array.from(samples!)).toEqual([0, 0.5, -1]);
    });

    it.each([
      ['not a WAV file', new TextEncoder().encode('just some text, not audio')],
      ['too short to be one', new Uint8Array(4)],
      ['another rate', aWav([1], { rate: 44100 })],
      ['two channels', aWav([1, 2], { channels: 2 })],
      ['8-bit samples', aWav([1], { bits: 8 })],
      ['compressed samples', aWav([1], { format: 3 })],
      ['a file with no chunks', aWav([1]).slice(0, 12)],
    ])('refuses %s', (_, bytes) => {
      // Act
      const [, failure] = models.wav.samplesFromWav(bytes);

      // Assert
      expect(failure).toEqual(new InvalidAudioFailure('format'));
    });

    it('refuses data that comes before any format', () => {
      // Arrange
      const wav = aWav([1, 2]);
      const fmtless = new Uint8Array([...wav.subarray(0, 12), ...wav.subarray(12 + 24)]);

      // Act
      const [, failure] = models.wav.samplesFromWav(fmtless);

      // Assert
      expect(failure).toEqual(new InvalidAudioFailure('format'));
    });

    it('refuses a recording longer than two minutes', () => {
      // Arrange
      const wav = aWav(new Array(SPEECH_RATE * MAX_SPEECH_SECONDS + 1).fill(0));

      // Act
      const [, failure] = models.wav.samplesFromWav(wav);

      // Assert
      expect(failure).toEqual(new InvalidAudioFailure('long'));
    });
  });
});
