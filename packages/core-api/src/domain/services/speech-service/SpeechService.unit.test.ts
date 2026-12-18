import { TestModels } from '../../../../test/TestModels';
import { FakeSpeechModel } from '../../../../test/TestSystem';
import { aWav } from '../../../../test/wav';
import { InvalidAudioFailure } from '../../models/InvalidAudioFailure';
import { SpeechUnavailableFailure } from '../../models/SpeechUnavailableFailure';
import { SpeechService } from './SpeechService';

const models = new TestModels();

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

describe('SpeechService', () => {
  it('prepares the model ahead of the first recording', async () => {
    // Arrange
    const model = new FakeSpeechModel();

    // Act
    const [, failure] = await new SpeechService(model, models.wav).prepare();

    // Assert
    expect({ failure, loads: model.loads }).toEqual({ failure: undefined, loads: 1 });
  });

  it('transcribes a recording in the language asked for, trimmed', async () => {
    // Arrange
    const model = new FakeSpeechModel();

    // Act
    const [heard] = await new SpeechService(model, models.wav).transcribe(
      base64(aWav([1, 2, 3])),
      'pt',
    );

    // Assert
    expect({ heard, calls: model.calls }).toEqual({
      heard: { text: 'Hello office' },
      calls: [{ samples: 3, language: 'pt' }],
    });
  });

  it('hears nothing in an empty recording, without loading the model', async () => {
    // Arrange
    const model = new FakeSpeechModel();

    // Act
    const [heard] = await new SpeechService(model, models.wav).transcribe(base64(aWav([])));

    // Assert
    expect({ heard, loads: model.loads }).toEqual({ heard: { text: '' }, loads: 0 });
  });

  it('refuses audio it cannot read', async () => {
    // Act
    const [, failure] = await new SpeechService(new FakeSpeechModel(), models.wav).transcribe(
      'bm90IGF1ZGlv',
    );

    // Assert
    expect(failure).toEqual(new InvalidAudioFailure('format'));
  });

  it('says so when the model cannot load or cannot hear', async () => {
    // Arrange
    const missing = new FakeSpeechModel();
    missing.failing = 'offline';
    const deaf = new FakeSpeechModel();
    deaf.deaf = 'out of memory';
    const audio = base64(aWav([1]));

    // Act
    const [, unloaded] = await new SpeechService(missing, models.wav).transcribe(audio);
    const [, unheard] = await new SpeechService(deaf, models.wav).transcribe(audio);

    // Assert
    expect([unloaded, unheard]).toEqual([
      new SpeechUnavailableFailure('offline'),
      new SpeechUnavailableFailure('out of memory'),
    ]);
  });
});
