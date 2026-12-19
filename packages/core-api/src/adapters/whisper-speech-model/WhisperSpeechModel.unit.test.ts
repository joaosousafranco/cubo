import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { SpeechUnavailableFailure } from '../../domain/models/SpeechUnavailableFailure';
import type { WhisperModelLoader } from '../whisper-model-loader/WhisperModelLoader';
import { WhisperSpeechModel } from './WhisperSpeechModel';

const folder = mock<OfficeDataFolder>({
  globalPath: (...segments: string[]) => join('/data', 'global', ...segments),
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('WhisperSpeechModel', () => {
  describe('happy path', () => {
    it('loads the model once, into the models folder, and writes down what it hears', async () => {
      // Arrange
      const transcribe = vi.fn(
        async (_samples: Float32Array, language?: string) => `hello ${language ?? 'any'}`,
      );
      const load = vi.fn(async () => transcribe);
      const model = new WhisperSpeechModel(folder, mock<WhisperModelLoader>({ load }));

      // Act
      const [, loadFailure] = await model.load();
      const [english] = await model.transcribe(new Float32Array(4), 'en');
      const [any] = await model.transcribe(new Float32Array(4));

      // Assert
      expect({ loadFailure, english, any, loads: load.mock.calls }).toEqual({
        loadFailure: undefined,
        english: 'hello en',
        any: 'hello any',
        loads: [[join('/data', 'global', 'models')]],
      });
    });
  });

  describe('error handling', () => {
    it('says why the model is unavailable and tries to load it again with the next recording', async () => {
      // Arrange
      const load = vi
        .fn<WhisperModelLoader['load']>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce('no disk')
        .mockResolvedValue(async () => 'back');
      const model = new WhisperSpeechModel(folder, mock<WhisperModelLoader>({ load }));

      // Act
      const [, offline] = await model.load();
      const [, noDisk] = await model.transcribe(new Float32Array(4));
      const [back] = await model.transcribe(new Float32Array(4));

      // Assert
      expect({ offline, noDisk, back }).toEqual({
        offline: new SpeechUnavailableFailure('offline'),
        noDisk: new SpeechUnavailableFailure('no disk'),
        back: 'back',
      });
    });

    it('says why a recording could not be written down', async () => {
      // Arrange
      const transcribe = vi.fn(async () => {
        throw new Error('bad audio');
      });
      const model = new WhisperSpeechModel(
        folder,
        mock<WhisperModelLoader>({ load: async () => transcribe }),
      );

      // Act
      const [, failure] = await model.transcribe(new Float32Array(4));

      // Assert
      expect(failure).toEqual(new SpeechUnavailableFailure('bad audio'));
    });
  });
});
