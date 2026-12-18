import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { TerminalNotFoundFailure } from '../../../domain/models/TerminalNotFoundFailure';
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
import { TerminalHistoryController } from './terminal-history.controller';

describe('TerminalHistoryController', () => {
  let app: INestApplication;
  let terminals: FloorTerminals;

  beforeEach(async () => {
    terminals = mock<FloorTerminals>({
      history: vi.fn().mockReturnValue(Ok({ text: 'hello', seq: 1 })),
    });
    app = await communicationTestingApp({
      controllers: [TerminalHistoryController],
      providers: [{ provide: FloorTerminals, useValue: terminals }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#history', () => {
    describe('happy path', () => {
      it('gives back what a tab printed', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/terminals/tab-1/history');

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(terminals.history).mock.calls,
        }).toEqual({ status: 200, body: { text: 'hello', seq: 1 }, calls: [['tab-1']] });
      });
    });

    describe('error handling', () => {
      it('answers 404 for a tab that is gone', async () => {
        // Arrange
        vi.mocked(terminals.history).mockReturnValue(Fail(new TerminalNotFoundFailure('nope')));

        // Act
        const response = await request(app.getHttpServer()).get('/api/terminals/nope/history');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 404,
          body: { name: 'TerminalNotFoundFailure', tabId: 'nope' },
        });
      });
    });
  });
});
