import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import { BrowserController } from './browser.controller';

describe('BrowserController', () => {
  let app: INestApplication;
  let browsers: FloorBrowsers;

  beforeEach(async () => {
    browsers = mock<FloorBrowsers>({
      start: answering(),
      navigate: answering(),
      back: answering(),
      forward: answering(),
      reload: answering(),
      close: answering(),
    });
    app = await communicationTestingApp({
      controllers: [BrowserController],
      providers: [{ provide: FloorBrowsers, useValue: browsers }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'browser.open',
        { floorId: 'floor-1', url: 'http://localhost:3000' },
        () => browsers.start,
        ['floor-1', { kind: 'you' }, 'http://localhost:3000'],
      ],
      [
        'browser.navigate',
        { tabId: 'tab-1', url: 'http://localhost:3000/a' },
        () => browsers.navigate,
        ['tab-1', 'http://localhost:3000/a'],
      ],
      ['browser.back', { tabId: 'tab-1' }, () => browsers.back, ['tab-1']],
      ['browser.forward', { tabId: 'tab-1' }, () => browsers.forward, ['tab-1']],
      ['browser.reload', { tabId: 'tab-1' }, () => browsers.reload, ['tab-1']],
      ['browser.close', { tabId: 'tab-1' }, () => browsers.close, ['tab-1']],
    ],
  );
});
