import { WHISPER_MODEL, WhisperModelLoader } from './WhisperModelLoader';

const transformers = vi.hoisted(() => {
  const recognise = vi.fn(async (_samples: Float32Array, options: Record<string, unknown>) => ({
    text: `heard ${String(options.language ?? 'any')}`,
  }));
  return {
    env: { cacheDir: '', allowLocalModels: true },
    recognise,
    pipeline: vi.fn(async () => recognise),
  };
});

vi.mock('@huggingface/transformers', () => ({
  env: transformers.env,
  pipeline: transformers.pipeline,
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('WhisperModelLoader', () => {
  describe('happy path', () => {
    it('loads Whisper from the cache folder only, and transcribes in the language given or the one it hears', async () => {
      // Arrange
      const loader = new WhisperModelLoader();
      const samples = new Float32Array(4);

      // Act
      const transcribe = await loader.load('/data/models');
      const english = await transcribe(samples, 'en');
      const any = await transcribe(samples);

      // Assert
      expect({
        env: transformers.env,
        pipeline: transformers.pipeline.mock.calls,
        recognised: transformers.recognise.mock.calls.map(([, options]) => options),
        english,
        any,
      }).toEqual({
        env: { cacheDir: '/data/models', allowLocalModels: false },
        pipeline: [['automatic-speech-recognition', WHISPER_MODEL, { dtype: 'q8' }]],
        recognised: [{ task: 'transcribe', language: 'en' }, { task: 'transcribe' }],
        english: 'heard en',
        any: 'heard any',
      });
    });
  });
});
