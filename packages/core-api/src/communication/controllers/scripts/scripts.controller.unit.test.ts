import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
import { ScriptsController } from './scripts.controller';

describe('ScriptsController', () => {
  let app: INestApplication;
  let scripts: KeptScriptsService;

  beforeEach(async () => {
    scripts = mock<KeptScriptsService>({
      keep: answering(),
      update: answering(),
      drop: answering(),
      remove: answering(),
      setScope: answering(),
    });
    app = await communicationTestingApp({
      controllers: [ScriptsController],
      providers: [{ provide: KeptScriptsService, useValue: scripts }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const details = { name: 'db-report', description: 'Counts.', usage: 'node {path}' };

  describePassThroughCommands(
    () => app,
    [
      ['scripts.keep', { scriptId: 's-1' }, () => scripts.keep, ['s-1'], null],
      [
        'scripts.update',
        { scriptId: 's-1', ...details },
        () => scripts.update,
        ['s-1', details],
        null,
      ],
      ['scripts.drop', { scriptId: 's-1' }, () => scripts.drop, ['s-1'], null],
      ['scripts.remove', { scriptId: 's-1' }, () => scripts.remove, ['s-1'], null],
      [
        'scripts.setScope',
        { scriptId: 's-1', scope: 'global' },
        () => scripts.setScope,
        ['s-1', 'global'],
        null,
      ],
    ],
  );
});
