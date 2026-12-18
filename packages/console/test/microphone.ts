/** What the stand-in microphone did, and how it should behave. */
export type MicrophoneStub = {
  /** How many tracks were stopped (the microphone let go). */
  stopped: number;
  /** Frames the audio was rendered into. */
  readonly frames: number[];
  /** The browser cannot decode what it recorded. */
  undecodable: boolean;
};

/**
 * Stands in for the browser's microphone and audio APIs, which jsdom lacks: `getUserMedia` (allowed, refused, or not
 * there at all), a recorder that hands over one chunk when stopped, and audio contexts that decode
 * it to a tenth of a second and render it as one sample at 0.5. Undo with `vi.unstubAllGlobals()`.
 */
export function stubMicrophone(
  microphone: 'allowed' | 'refused' | 'missing' = 'allowed',
): MicrophoneStub {
  const stub: MicrophoneStub = { stopped: 0, frames: [], undecodable: false };
  const stream = { getTracks: () => [{ stop: () => (stub.stopped += 1) }] };
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices:
      microphone === 'missing'
        ? undefined
        : {
            getUserMedia: () =>
              microphone === 'allowed'
                ? Promise.resolve(stream)
                : Promise.reject(new Error('denied')),
          },
  });
  vi.stubGlobal(
    'MediaRecorder',
    class {
      mimeType = 'audio/webm';
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {}
      stop() {
        this.ondataavailable?.({ data: new Blob(['sound']) });
        this.onstop?.();
      }
    },
  );
  vi.stubGlobal(
    'AudioContext',
    class {
      decodeAudioData() {
        return stub.undecodable
          ? Promise.reject(new Error('bad audio'))
          : Promise.resolve({ duration: 0.1 });
      }
      close() {
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      destination = {};
      constructor(_channels: number, frames: number) {
        stub.frames.push(frames);
      }
      createBufferSource() {
        return { buffer: null, connect() {}, start() {} };
      }
      startRendering() {
        return Promise.resolve({ getChannelData: () => new Float32Array([0.5]) });
      }
    },
  );
  return stub;
}
