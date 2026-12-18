import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
} from '../../../../test/CommunicationTesting';
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
import { TerminalsController } from './terminals.controller';

describe('TerminalsController', () => {
  let app: INestApplication;
  let terminals: FloorTerminals;

  beforeEach(async () => {
    terminals = mock<FloorTerminals>({
      start: answering(),
      input: answering(),
      resize: answering(),
      close: answering(),
    });
    app = await communicationTestingApp({
      controllers: [TerminalsController],
      providers: [{ provide: FloorTerminals, useValue: terminals }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'terminals.open',
        { floorId: 'floor-1', cols: 80, rows: 24 },
        () => terminals.start,
        ['floor-1', { kind: 'you' }, { cols: 80, rows: 24 }],
      ],
      [
        'terminals.write',
        { tabId: 'tab-1', data: 'ls\r' },
        () => terminals.input,
        ['tab-1', 'ls\r'],
      ],
      [
        'terminals.resize',
        { tabId: 'tab-1', cols: 100, rows: 30 },
        () => terminals.resize,
        ['tab-1', 100, 30],
      ],
      ['terminals.close', { tabId: 'tab-1' }, () => terminals.close, ['tab-1']],
    ],
  );
});
