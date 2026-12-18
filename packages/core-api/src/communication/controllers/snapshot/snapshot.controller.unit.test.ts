import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';
import { SnapshotController } from './snapshot.controller';

describe('SnapshotController', () => {
  let app: INestApplication;
  let queries: OfficeQueries;

  beforeEach(async () => {
    queries = mock<OfficeQueries>({ snapshot: vi.fn().mockResolvedValue(Ok({ floors: [] })) });
    app = await communicationTestingApp({
      controllers: [SnapshotController],
      providers: [{ provide: OfficeQueries, useValue: queries }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#snapshot', () => {
    describe('happy path', () => {
      it('serves the office snapshot', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/snapshot');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { floors: [] },
        });
      });
    });

    describe('error handling', () => {
      it('reports a snapshot that cannot be read', async () => {
        // Arrange
        vi.mocked(queries.snapshot).mockResolvedValue(Fail(new StorageFailure(new Error('disk'))));

        // Act
        const response = await request(app.getHttpServer()).get('/api/snapshot');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 500,
          body: { name: 'StorageFailure', message: 'disk' },
        });
      });
    });
  });
});
