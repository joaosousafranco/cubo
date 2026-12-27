import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { EventProposalNotFoundFailure } from '../../../domain/models/EventProposalNotFoundFailure';
import { EventProposalOutdatedFailure } from '../../../domain/models/EventProposalOutdatedFailure';
import { InvalidRepeatFailure } from '../../../domain/models/InvalidRepeatFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { SecurityLog } from '../../../domain/ports/SecurityLog';
import { ConsolePairing } from '../../../domain/services/console-pairing/ConsolePairing';
import { EventTriggerProposals } from '../../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { ConsoleKeyGuard } from '../../middlewares/console-key/ConsoleKeyGuard';
import { EventTriggerProposalsController } from './event-trigger-proposals.controller';

const CONSOLE = 'http://127.0.0.1:4517';
const GOOD_KEY = 'good-key';
const TOKEN = 'secret-token';

describe('EventTriggerProposalsController', () => {
  let app: INestApplication;
  let proposals: EventTriggerProposals;
  let approvals: { command?: string }[];

  beforeEach(async () => {
    approvals = [];
    proposals = mock<EventTriggerProposals>({
      approve: vi.fn().mockResolvedValue(Ok(undefined)),
      decline: vi.fn().mockResolvedValue(Ok(undefined)),
    });
    const origins = new ConsoleOrigins();
    origins.listen({ host: '127.0.0.1', port: 4517 }, false);
    app = await communicationTestingApp({
      fromConsole: 'by-guard',
      controllers: [EventTriggerProposalsController],
      providers: [
        { provide: APP_GUARD, useClass: ConsoleKeyGuard },
        { provide: ConsoleOrigins, useValue: origins },
        { provide: EventTriggerProposals, useValue: proposals },
        {
          provide: SecurityLog,
          useValue: mock<SecurityLog>({
            approval: (record: { command?: string }) => approvals.push(record),
          }),
        },
        {
          provide: ConsolePairing,
          useValue: mock<ConsolePairing>({ holds: (key: string | undefined) => key === GOOD_KEY }),
        },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (path: string, body: object, paired = true) =>
    request(app.getHttpServer())
      .post(path)
      .set({
        Authorization: `Bearer ${TOKEN}`,
        ...(paired ? { 'Cubo-Console-Key': GOOD_KEY, Origin: CONSOLE } : {}),
      })
      .send(body);

  describe('#approve', () => {
    describe('happy path', () => {
      it('starts the automation on the types the user chose, with the console’s key', async () => {
        // Act
        const response = await post('/api/event-trigger-proposals/p-1/approve', {
          types: ['pull_request'],
        });

        // Assert
        expect({
          status: response.status,
          calls: vi.mocked(proposals.approve).mock.calls,
        }).toEqual({ status: 200, calls: [['p-1', ['pull_request']]] });
      });
    });

    describe('unhappy path', () => {
      it('is refused with the token alone, as a tool, an agent or a program with the token would call it', async () => {
        // Act
        const response = await post(
          '/api/event-trigger-proposals/p-1/approve',
          { types: ['pull_request'] },
          false,
        );

        // Assert
        expect({
          status: response.status,
          name: response.body.name ?? response.body.failure?.name ?? response.body.message?.name,
          approved: vi.mocked(proposals.approve).mock.calls,
        }).toEqual({ status: 403, name: 'ConsoleKeyRequiredFailure', approved: [] });
      });

      it('is refused with a wrong key', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .post('/api/event-trigger-proposals/p-1/approve')
          .set({ Authorization: `Bearer ${TOKEN}`, 'Cubo-Console-Key': 'wrong', Origin: CONSOLE })
          .send({ types: ['pull_request'] });

        // Assert
        expect({
          status: response.status,
          approved: vi.mocked(proposals.approve).mock.calls,
        }).toEqual({ status: 403, approved: [] });
      });

      it('refuses a body that does not say the event types', async () => {
        // Act
        const response = await post('/api/event-trigger-proposals/p-1/approve', {});

        // Assert
        expect({
          status: response.status,
          body: response.body.name,
          approved: vi.mocked(proposals.approve).mock.calls,
        }).toEqual({ status: 400, body: 'InvalidRequestFailure', approved: [] });
      });

      it('answers 404 for a proposal that is not waiting', async () => {
        // Arrange
        vi.mocked(proposals.approve).mockResolvedValue(
          Fail(new EventProposalNotFoundFailure('p-9')),
        );

        // Act
        const response = await post('/api/event-trigger-proposals/p-9/approve', {
          types: ['push'],
        });

        // Assert
        expect({ status: response.status, name: response.body.name }).toEqual({
          status: 404,
          name: 'EventProposalNotFoundFailure',
        });
      });

      it('answers 409 for a proposal the automation no longer matches', async () => {
        // Arrange
        vi.mocked(proposals.approve).mockResolvedValue(
          Fail(new EventProposalOutdatedFailure('p-1')),
        );

        // Act
        const response = await post('/api/event-trigger-proposals/p-1/approve', {
          types: ['push'],
        });

        // Assert
        expect({ status: response.status, name: response.body.name }).toEqual({
          status: 409,
          name: 'EventProposalOutdatedFailure',
        });
      });

      it('answers 400 for a proposal that cannot be applied', async () => {
        // Arrange
        vi.mocked(proposals.approve).mockResolvedValue(
          Fail(new InvalidRepeatFailure('This task does not repeat any more.')),
        );

        // Act
        const response = await post('/api/event-trigger-proposals/p-1/approve', {
          types: ['push'],
        });

        // Assert
        expect({ status: response.status, message: response.body.message }).toEqual({
          status: 400,
          message: 'This task does not repeat any more.',
        });
      });

      it('answers 500 when the office cannot store the decision', async () => {
        // Arrange
        vi.mocked(proposals.approve).mockResolvedValue(Fail(new StorageFailure(new Error('disk'))));

        // Act
        const response = await post('/api/event-trigger-proposals/p-1/approve', {
          types: ['push'],
        });

        // Assert
        expect(response.status).toBe(500);
      });
    });
  });

  describe('#decline', () => {
    describe('happy path', () => {
      it('leaves the automation as it is, with the console’s key', async () => {
        // Act
        const response = await post('/api/event-trigger-proposals/p-1/decline', {});

        // Assert
        expect({
          status: response.status,
          calls: vi.mocked(proposals.decline).mock.calls,
        }).toEqual({ status: 200, calls: [['p-1']] });
      });
    });

    describe('unhappy path', () => {
      it('is refused with the token alone', async () => {
        // Act
        const response = await post('/api/event-trigger-proposals/p-1/decline', {}, false);

        // Assert
        expect({ status: response.status, calls: vi.mocked(proposals.decline).mock.calls }).toEqual(
          {
            status: 403,
            calls: [],
          },
        );
      });

      it('answers 404 for a proposal that is not waiting', async () => {
        // Arrange
        vi.mocked(proposals.decline).mockResolvedValue(
          Fail(new EventProposalNotFoundFailure('p-9')),
        );

        // Act
        const response = await post('/api/event-trigger-proposals/p-9/decline', {});

        // Assert
        expect(response.status).toBe(404);
      });
    });
  });

  describe('the approval class', () => {
    it('logs each decision under its own name in the security log', async () => {
      // Act
      await post('/api/event-trigger-proposals/p-1/approve', { types: ['push'] });
      await post('/api/event-trigger-proposals/p-1/decline', {});

      // Assert
      expect(approvals.map((record) => record.command)).toEqual([
        'eventTriggerProposals.approve',
        'eventTriggerProposals.decline',
      ]);
    });
  });
});
