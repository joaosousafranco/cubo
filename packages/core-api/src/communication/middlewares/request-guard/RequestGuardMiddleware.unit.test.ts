import { mock } from '@jsfsi-core/ts-crossplatform';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RequestGuard } from './RequestGuard';
import { RequestGuardMiddleware } from './RequestGuardMiddleware';

const TOKEN = 'test-token';

@Controller()
class OfficeRoutesController {
  @Get('api/snapshot')
  snapshot(): object {
    return { floors: [] };
  }

  @Get('page')
  page(): object {
    return { page: true };
  }
}

describe('RequestGuardMiddleware', () => {
  let app: INestApplication;

  beforeEach(async () => {
    app = await communicationTestingApp({
      controllers: [OfficeRoutesController],
      providers: [
        RequestGuard,
        { provide: AccessTokenFile, useValue: mock<AccessTokenFile>({ token: async () => TOKEN }) },
      ],
      middlewares: [RequestGuardMiddleware],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('#use', () => {
    describe('happy path', () => {
      it('lets a request with the token through to its route', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get('/api/snapshot')
          .set('host', '127.0.0.1:4517')
          .set('authorization', `Bearer ${TOKEN}`);

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { floors: [] },
        });
      });

      it('lets pages outside the api through without the token', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get('/page')
          .set('host', 'localhost:4517');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { page: true },
        });
      });
    });

    describe('error handling', () => {
      it('refuses requests without the token', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get('/api/snapshot')
          .set('host', '127.0.0.1:4517');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 401,
          body: { name: 'UnauthorizedFailure' },
        });
      });

      it.each([
        ['upper case', '/API/snapshot'],
        ['mixed case', '/Api/snapshot'],
        ['a trailing slash', '/api/snapshot/'],
        ['an encoded letter', '/%61pi/snapshot'],
        ['an encoded slash', '/api%2Fsnapshot'],
        ['a doubled slash', '//api/snapshot'],
        ['a doubled slash inside', '/api//snapshot'],
        ['no slash after api', '/api'],
      ])('refuses an API path written with %s without the token', async (_name, path) => {
        // Act
        const response = await request(app.getHttpServer()).get(path).set('host', '127.0.0.1:4517');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 401,
          body: { name: 'UnauthorizedFailure' },
        });
      });

      it.each([['/API/snapshot'], ['/Api/snapshot/']])(
        'answers the route written as %s only with the token',
        async (path) => {
          // Act
          const response = await request(app.getHttpServer())
            .get(path)
            .set('host', '127.0.0.1:4517')
            .set('authorization', `Bearer ${TOKEN}`);

          // Assert
          expect({ status: response.status, body: response.body }).toEqual({
            status: 200,
            body: { floors: [] },
          });
        },
      );

      it('refuses requests for another host, even to an address no route answers', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get('/api/nothing')
          .set('host', 'evil.test')
          .set('authorization', `Bearer ${TOKEN}`);

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 421,
          body: { name: 'WrongHostFailure' },
        });
      });
    });
  });
});
