import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { SettingsService } from '../../../domain/services/settings-service/SettingsService';
import { PreferencesController } from './preferences.controller';

describe('PreferencesController', () => {
  let app: INestApplication;
  let settings: SettingsService;

  beforeEach(async () => {
    settings = mock<SettingsService>({ keepPreference: answering() });
    app = await communicationTestingApp({
      controllers: [PreferencesController],
      providers: [{ provide: SettingsService, useValue: settings }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'preferences.set',
        { key: 'theme', value: 'dark' },
        () => settings.keepPreference,
        ['theme', 'dark'],
      ],
    ],
  );
});
