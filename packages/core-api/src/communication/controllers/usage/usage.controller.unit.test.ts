import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { UsageQueries } from '../../../domain/services/usage-queries/UsageQueries';
import { UsageController } from './usage.controller';

describe('UsageController', () => {
  let app: INestApplication;
  let usage: UsageQueries;

  beforeEach(async () => {
    usage = mock<UsageQueries>({
      report: vi.fn().mockReturnValue({ period: 'month' }),
      slots: vi.fn().mockReturnValue({ slots: 4 }),
    });
    app = await communicationTestingApp({
      controllers: [UsageController],
      providers: [{ provide: UsageQueries, useValue: usage }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#report', () => {
    describe('happy path', () => {
      it('serves the token report for the query in the address, which the queries read themselves', async () => {
        // Act
        const response = await request(app.getHttpServer()).get(
          '/api/usage?period=month&floorId=floor-1',
        );

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(usage.report).mock.calls,
        }).toEqual({
          status: 200,
          body: { period: 'month' },
          calls: [[{ period: 'month', floorId: 'floor-1' }]],
        });
      });
    });
  });

  describe('#slots', () => {
    describe('happy path', () => {
      it('serves the slots now', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/api/slots');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { slots: 4 },
        });
      });
    });
  });
});
