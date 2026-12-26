import { mock } from '@jsfsi-core/ts-crossplatform';
import { Controller, Get, type INestApplication, Post } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RawFileToken } from '../../../adapters/raw-file-token/RawFileToken';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { RawToken } from '../../../domain/ports/RawToken';
import { RequestGuard } from './RequestGuard';
import { RequestGuardMiddleware } from './RequestGuardMiddleware';

const TOKEN = 'test-token';
const rawTokens = new RawFileToken();
const RAW = rawTokens.tokenFor('floor-1', 'floor');

const consoleOrigins = new ConsoleOrigins();
consoleOrigins.listen({ host: '127.0.0.1', port: 4517 }, false);

@Controller()
class OfficeRoutesController {
  @Get('api/snapshot')
  snapshot(): object {
    return { floors: [] };
  }

  @Post('api/pair')
  pair(): object {
    return { paired: true };
  }

  @Get('api/raw/:token/:floorId/{*path}')
  raw(): object {
    return { raw: true };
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
        { provide: ConsoleOrigins, useValue: consoleOrigins },
        { provide: AccessTokenFile, useValue: mock<AccessTokenFile>({ token: async () => TOKEN }) },
        { provide: RawToken, useValue: rawTokens },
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

      it('lets the console’s own page pair without the token', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .post('/api/pair')
          .set('host', '127.0.0.1:4517')
          .set('origin', 'http://127.0.0.1:4517');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 201,
          body: { paired: true },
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

    describe('raw files', () => {
      it('opens a raw file for the raw token in its path, without any header', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get(`/api/raw/${RAW}/floor-1/floor/index.html`)
          .set('host', '127.0.0.1:4517');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 200,
          body: { raw: true },
        });
      });

      it.each([
        ['the office token in its path', `/api/raw/${TOKEN}/floor-1/floor/index.html`],
        ['no token in its path', '/api/raw/floor-1/floor/index.html'],
      ])(
        'refuses a raw file with %s, even with the office token as a header',
        async (_name, url) => {
          // Act
          const response = await request(app.getHttpServer())
            .get(url)
            .set('host', '127.0.0.1:4517')
            .set('authorization', `Bearer ${TOKEN}`);

          // Assert
          expect(response.status).toBe(401);
        },
      );

      it('refuses the raw token as a header on the office’s other routes', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .get('/api/snapshot')
          .set('host', '127.0.0.1:4517')
          .set('authorization', `Bearer ${RAW}`);

        // Assert
        expect(response.status).toBe(401);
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

      it('refuses pairing from a page that is not the console', async () => {
        // Act
        const response = await request(app.getHttpServer())
          .post('/api/pair')
          .set('host', '127.0.0.1:4517')
          .set('origin', 'http://127.0.0.1:5173');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 403,
          body: { name: 'WrongOriginFailure' },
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
