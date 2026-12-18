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
      input: answering(),
      watch: answering(),
      unwatch: answering(),
    });
    app = await communicationTestingApp({
      controllers: [BrowserController],
      providers: [{ provide: FloorBrowsers, useValue: browsers }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const typed = { kind: 'text', text: 'hi' };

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
      ['browser.input', { tabId: 'tab-1', input: typed }, () => browsers.input, ['tab-1', typed]],
      [
        'browser.watch',
        { tabId: 'tab-1', width: 800, height: 600 },
        () => browsers.watch,
        ['tab-1', 800, 600],
      ],
      ['browser.unwatch', { tabId: 'tab-1' }, () => browsers.unwatch, ['tab-1']],
    ],
  );
});
