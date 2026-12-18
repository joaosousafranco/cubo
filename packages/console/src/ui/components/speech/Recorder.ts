import { Fail, Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { SPEECH_RATE, wavFromSamples } from './Wav';

/** The browser gave no microphone: none is there, or the user said no. */
export class MicrophoneFailure extends Failure {}

/** What the browser recorded could not be turned into audio the office reads. */
export class RecordingFailure extends Failure {}

/** A recording under way: stop it for its audio, or cancel it. */
export type Recording = {
  stop(): Promise<Result<Uint8Array<ArrayBuffer>, RecordingFailure>>;
  cancel(): void;
};

/** Audio in whatever the browser records (often Opus in WebM) as 16 kHz mono WAV. */
async function toWav(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const decoder = new AudioContext();
  const decoded = await decoder
    .decodeAudioData(await blob.arrayBuffer())
    .finally(() => void decoder.close());
  const renderer = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil(decoded.duration * SPEECH_RATE)),
    SPEECH_RATE,
  );
  const source = renderer.createBufferSource();
  source.buffer = decoded;
  source.connect(renderer.destination);
  source.start();
  const rendered = await renderer.startRendering();
  return wavFromSamples(rendered.getChannelData(0));
}

/** Starts recording from the microphone; the browser asks the user the first time. */
export async function startRecording(): Promise<Result<Recording, MicrophoneFailure>> {
  const stream = await navigator.mediaDevices
    ?.getUserMedia({ audio: { channelCount: 1 } })
    .catch(() => undefined);
  if (!stream) return Fail(new MicrophoneFailure());
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
  };
  recorder.start();
  return Ok({
    stop: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          release();
          toWav(new Blob(chunks, { type: recorder.mimeType })).then(
            (wav) => resolve(Ok(wav)),
            () => resolve(Fail(new RecordingFailure())),
          );
        };
        recorder.stop();
      }),
    cancel: () => {
      recorder.onstop = null;
      recorder.stop();
      release();
    },
  });
}
