import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { KeptScriptNotFoundFailure } from '../../../domain/models/KeptScriptNotFoundFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
import { ScriptTextController } from './script-text.controller';

describe('ScriptTextController', () => {
  let app: INestApplication;
  let scripts: KeptScriptsService;

  beforeEach(async () => {
    scripts = mock<KeptScriptsService>({ text: vi.fn().mockResolvedValue(Ok('echo 1')) });
    app = await communicationTestingApp({
      controllers: [ScriptTextController],
      providers: [{ provide: KeptScriptsService, useValue: scripts }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#text', () => {
    describe('happy path', () => {
      it('serves a script’s text', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/scripts/s-1/text');

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(scripts.text).mock.calls,
        }).toEqual({ status: 200, body: { text: 'echo 1' }, calls: [['s-1']] });
      });
    });

    describe('error handling', () => {
      it.each([
        [
          new KeptScriptNotFoundFailure('nope'),
          404,
          { name: 'KeptScriptNotFoundFailure', scriptId: 'nope' },
        ],
        [new StorageFailure('disk'), 500, { name: 'StorageFailure', message: 'disk' }],
      ])('answers when the text cannot be had: %s', async (failure, status, body) => {
        // Arrange
        vi.mocked(scripts.text).mockResolvedValue(Fail(failure));

        // Act
        const response = await request(app.getHttpServer()).get('/api/scripts/nope/text');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({ status, body });
      });
    });
  });
});
