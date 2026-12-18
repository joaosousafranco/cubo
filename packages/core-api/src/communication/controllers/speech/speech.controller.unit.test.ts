import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { SpeechService } from '../../../domain/services/speech-service/SpeechService';
import { SpeechController } from './speech.controller';

describe('SpeechController', () => {
  let app: INestApplication;
  let speech: SpeechService;

  beforeEach(async () => {
    speech = mock<SpeechService>({ prepare: answering(), transcribe: answering() });
    app = await communicationTestingApp({
      controllers: [SpeechController],
      providers: [{ provide: SpeechService, useValue: speech }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      ['speech.prepare', {}, () => speech.prepare, []],
      [
        'speech.transcribe',
        { audio: 'UklGRg==', language: 'pt' },
        () => speech.transcribe,
        ['UklGRg==', 'pt'],
      ],
    ],
  );
});
