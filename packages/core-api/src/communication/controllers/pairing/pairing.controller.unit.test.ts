import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { PairingFailure } from '../../../domain/models/PairingFailure';
import { OfficeToken } from '../../../domain/ports/OfficeToken';
import { ConsolePairing } from '../../../domain/services/console-pairing/ConsolePairing';
import { PairingController } from './pairing.controller';

describe('PairingController', () => {
  let app: INestApplication;
  let pairing: ConsolePairing;

  beforeEach(async () => {
    pairing = mock<ConsolePairing>({
      exchange: vi.fn().mockReturnValue(Ok({ key: 'the-key' })),
      holds: vi.fn((key: string | undefined) => key === 'the-key'),
    });
    app = await communicationTestingApp({
      controllers: [PairingController],
      providers: [
        { provide: ConsolePairing, useValue: pairing },
        { provide: OfficeToken, useValue: mock<OfficeToken>({ token: async () => 'the-token' }) },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#pair', () => {
    describe('happy path', () => {
      it('swaps a code for the office’s token and a key', async () => {
        // Act
        const response = await request(app.getHttpServer()).post('/api/pair').send({ code: 'c-1' });

        // Assert
        expect({
          status: response.status,
          body: response.body,
          calls: vi.mocked(pairing.exchange).mock.calls,
        }).toEqual({
          status: 200,
          body: { token: 'the-token', key: 'the-key' },
          calls: [['c-1']],
        });
      });
    });

    describe('error handling', () => {
      it.each([
        ['unknown', 401],
        ['expired', 401],
        ['used', 401],
        ['too-many', 429],
      ] as const)(
        'answers a %s code with %i and the reason, and hands out nothing',
        async (reason, status) => {
          // Arrange
          vi.mocked(pairing.exchange).mockReturnValue(Fail(new PairingFailure(reason)));

          // Act
          const response = await request(app.getHttpServer())
            .post('/api/pair')
            .send({ code: 'c-1' });

          // Assert
          expect({ status: response.status, body: response.body }).toEqual({
            status,
            body: { name: 'PairingFailure', reason },
          });
        },
      );

      it.each([[{}], [{ code: '' }], [{ code: 7 }], [{ code: 'x'.repeat(201) }]])(
        'refuses the body %j without trying a swap',
        async (body) => {
          // Act
          const response = await request(app.getHttpServer()).post('/api/pair').send(body);

          // Assert
          expect({
            status: response.status,
            body: response.body,
            calls: vi.mocked(pairing.exchange).mock.calls,
          }).toEqual({ status: 400, body: { name: 'InvalidRequestFailure' }, calls: [] });
        },
      );
    });
  });

  describe('#status', () => {
    describe('happy path', () => {
      it.each([
        ['the-key', true],
        ['another', false],
        [undefined, false],
      ])('says whether the console key %s is held', async (key, paired) => {
        // Act
        const call = request(app.getHttpServer()).get('/api/pair/status');
        const response = await (key ? call.set('Cubo-Console-Key', key) : call);

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { paired },
        });
      });
    });
  });
});
