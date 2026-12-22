import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { flushPromises } from '../../../../test/flush';
import { stubMicrophone } from '../../../../test/microphone';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { MicButton } from './MicButton';
import { MicrophoneFailure, RecordingFailure, startRecording } from './Recorder';
import { wavFromSamples } from './Wav';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

const WAV_OF_HALF = [...wavFromSamples(new Float32Array([0.5]))];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(toast.error).mockClear();
});

describe('wavFromSamples', () => {
  it('writes 16 kHz mono 16-bit WAV, keeping samples within range', () => {
    // Act
    const wav = wavFromSamples(new Float32Array([0, 1, -1, 2]));

    // Assert
    const view = new DataView(wav.buffer);
    expect({
      riff: new TextDecoder().decode(wav.subarray(0, 4)),
      rate: view.getUint32(24, true),
      channels: view.getUint16(22, true),
      bits: view.getUint16(34, true),
      samples: [0, 1, 2, 3].map((index) => view.getInt16(44 + index * 2, true)),
    }).toEqual({
      riff: 'RIFF',
      rate: 16000,
      channels: 1,
      bits: 16,
      samples: [0, 32767, -32768, 32767],
    });
  });
});

describe('startRecording', () => {
  it('records from the microphone and hands back 16 kHz WAV, letting the microphone go', async () => {
    // Arrange
    const microphone = stubMicrophone();

    // Act
    const [recording] = await startRecording();
    const [wav] = await recording!.stop();

    // Assert
    expect({ wav: [...wav!], frames: microphone.frames, stopped: microphone.stopped }).toEqual({
      wav: WAV_OF_HALF,
      frames: [1600],
      stopped: 1,
    });
  });

  it.each([
    ['refused', 'refused' as const],
    ['missing', 'missing' as const],
  ])('fails when the microphone is %s', async (_, microphone) => {
    // Arrange
    stubMicrophone(microphone);

    // Act
    const [, failure] = await startRecording();

    // Assert
    expect(failure).toBeInstanceOf(MicrophoneFailure);
  });

  it('fails when what it recorded cannot be decoded', async () => {
    // Arrange
    const microphone = stubMicrophone();
    microphone.undecodable = true;
    const [recording] = await startRecording();

    // Act
    const [, failure] = await recording!.stop();

    // Assert
    expect(failure).toBeInstanceOf(RecordingFailure);
  });

  it('cancels a recording, letting the microphone go without decoding anything', async () => {
    // Arrange
    const microphone = stubMicrophone();
    const [recording] = await startRecording();

    // Act
    recording!.cancel();

    // Assert
    expect({ stopped: microphone.stopped, frames: microphone.frames }).toEqual({
      stopped: 1,
      frames: [],
    });
  });
});

function Box({ start = 'Fix it' }: { start?: string }) {
  const [text, setText] = useState(start);
  return (
    <div>
      <output>{text}</output>
      <MicButton onText={(words) => setText(`${text} ${words}`)} />
    </div>
  );
}

describe('MicButton', () => {
  it('records, warms the model, and puts the words it heard in the text', async () => {
    // Arrange
    stubMicrophone();
    const client = new FakeOfficeClient();
    client.commandResults['speech.transcribe'] = Ok({ text: 'and test it' });
    const { user } = renderWithOffice(<Box />, { client });

    // Act
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    const recording = screen
      .getByRole('button', { name: 'Stop and transcribe' })
      .getAttribute('aria-pressed');
    await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));
    await screen.findByText('Fix it and test it');

    // Assert
    expect({
      recording,
      sent: client.commands.map((command) => command.name),
      audio: client.commands[1]?.input,
      text: screen.getByRole('status').textContent,
    }).toEqual({
      recording: 'true',
      sent: ['speech.prepare', 'speech.transcribe'],
      audio: { audio: btoa(String.fromCharCode(...WAV_OF_HALF)) },
      text: 'Fix it and test it',
    });
  });

  it('leaves the text as it was when nothing was heard', async () => {
    // Arrange
    stubMicrophone();
    const client = new FakeOfficeClient();
    client.commandResults['speech.transcribe'] = Ok({ text: '' });
    const { user } = renderWithOffice(<Box />, { client });

    // Act
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));
    await screen.findByRole('button', { name: 'Speak instead of typing' });

    // Assert
    expect(screen.getByRole('status').textContent).toBe('Fix it');
  });

  it('says when there is no microphone', async () => {
    // Arrange
    stubMicrophone('refused');
    const { user } = renderWithOffice(<Box />);

    // Act
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));

    // Assert
    expect({
      said: vi.mocked(toast.error).mock.calls,
      button: screen
        .getByRole('button', { name: 'Speak instead of typing' })
        .getAttribute('aria-pressed'),
    }).toEqual({
      said: [['No microphone: let this page use it, or plug one in.']],
      button: 'false',
    });
  });

  it('says when the recording cannot be read, and sends nothing', async () => {
    // Arrange
    const microphone = stubMicrophone();
    microphone.undecodable = true;
    const { user, client } = renderWithOffice(<Box />);

    // Act
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    await user.click(screen.getByRole('button', { name: 'Stop and transcribe' }));
    await screen.findByRole('button', { name: 'Speak instead of typing' });

    // Assert
    expect({
      said: vi.mocked(toast.error).mock.calls,
      sent: client.commands.map((c) => c.name),
    }).toEqual({
      said: [['The recording could not be read. Try again.']],
      sent: ['speech.prepare'],
    });
  });

  it('stops by itself after two minutes', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubMicrophone();
    const { user, client } = renderWithOffice(<Box />);
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));
    await flushPromises();

    // Act
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    await flushPromises();
    vi.useRealTimers();
    await screen.findByRole('button', { name: 'Speak instead of typing' });

    // Assert
    expect(client.commands.map((command) => command.name)).toEqual([
      'speech.prepare',
      'speech.transcribe',
    ]);
  });

  it('lets the microphone go when it closes mid-recording', async () => {
    // Arrange
    const microphone = stubMicrophone();
    const { user, unmount } = renderWithOffice(<Box />);
    await user.click(screen.getByRole('button', { name: 'Speak instead of typing' }));

    // Act
    unmount();

    // Assert
    expect(microphone.stopped).toBe(1);
  });
});
