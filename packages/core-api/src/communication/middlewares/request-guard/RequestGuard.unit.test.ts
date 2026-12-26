import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RawFileToken } from '../../../adapters/raw-file-token/RawFileToken';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { RawToken } from '../../../domain/ports/RawToken';
import { RequestGuard } from './RequestGuard';

const TOKEN = 'secret-token';
const rawTokens = new RawFileToken();
const RAW = rawTokens.tokenFor('floor-1', 'floor');

function consoleOrigins(host: string, configured: readonly string[]): ConsoleOrigins {
  const origins = new ConsoleOrigins();
  origins.listen({ host, port: 4517 }, false, configured);
  return origins;
}

describe('RequestGuard', () => {
  let app: INestApplication;

  async function guardOn(
    host = '127.0.0.1',
    configured: readonly string[] = [],
  ): Promise<RequestGuard> {
    vi.stubEnv('CUBO_HOST', host);
    app = await communicationTestingApp({
      providers: [
        RequestGuard,
        { provide: ConsoleOrigins, useValue: consoleOrigins(host, configured) },
        { provide: AccessTokenFile, useValue: mock<AccessTokenFile>({ token: async () => TOKEN }) },
        { provide: RawToken, useValue: rawTokens },
      ],
    });
    return app.get(RequestGuard);
  }

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
  });

  describe('#check', () => {
    describe('happy path', () => {
      it.each([['localhost:4517'], ['127.0.0.1:4517'], ['[::1]:4517'], ['LOCALHOST']])(
        'lets pages through on the loopback host %s',
        async (host) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({ host, url: '/', authorization: undefined });

          // Assert
          expect(verdict).toBe('allowed');
        },
      );

      it.each([['localhost'], ['::1']])(
        'keeps to loopback hosts when it listens on %s',
        async (listening) => {
          // Arrange
          const guard = await guardOn(listening);

          // Act
          const verdict = await guard.check({
            host: '192.168.1.4:4517',
            url: '/',
            authorization: undefined,
          });

          // Assert
          expect(verdict).toBe('wrong-host');
        },
      );

      it('accepts any host when it listens for remote access', async () => {
        // Arrange
        const guard = await guardOn('0.0.0.0');

        // Act
        const verdict = await guard.check({
          host: '192.168.1.4:4517',
          url: '/',
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('takes a console at the address a remote office was given, or listed, never at the request’s own host', async () => {
        // Arrange
        const guard = await guardOn('office.example', ['https://proxy.example']);
        const check = (origin: string, host: string) =>
          guard.check({
            method: 'POST',
            host,
            url: '/api/commands/tasks.create',
            authorization: `Bearer ${TOKEN}`,
            origin,
          });

        // Act
        const verdicts = await Promise.all([
          check('http://office.example:4517', 'office.example:4517'),
          check('https://proxy.example', 'proxy.example'),
          check('http://rebound.example:4517', 'rebound.example:4517'),
          check('http://proxy.example', 'proxy.example'),
        ]);

        // Assert
        expect(verdicts).toEqual(['allowed', 'allowed', 'wrong-origin', 'wrong-origin']);
      });

      it('accepts the token as a bearer header', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: '/api/snapshot',
          authorization: `Bearer ${TOKEN}`,
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('accepts the token as a query parameter', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: `/api/events?token=${TOKEN}`,
          authorization: undefined,
          upgrade: 'WebSocket',
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it.each(['/api/events', '/api/browser'])(
        'refuses the token in the address on %s when the request is not a socket upgrade',
        async (path) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdicts = await Promise.all(
            [undefined, 'h2c'].map((upgrade) =>
              guard.check({
                method: 'GET',
                host: 'localhost',
                url: `${path}?token=${TOKEN}`,
                authorization: undefined,
                upgrade,
              }),
            ),
          );

          // Assert
          expect(verdicts).toEqual(['unauthorized', 'unauthorized']);
        },
      );

      it.each(['GET', 'HEAD'])(
        'accepts a raw file with the raw token in its path on %s, whatever page asks for it',
        async (method) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            method,
            host: 'localhost',
            url: `/api/raw/${RAW}/floor-1/floor/index.html`,
            authorization: undefined,
            origin: 'null',
          });

          // Assert
          expect(verdict).toBe('allowed');
        },
      );
    });

    describe('pairing', () => {
      it('lets a console pair without the token', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'POST',
          host: '127.0.0.1:4517',
          url: '/api/pair',
          authorization: undefined,
          origin: 'http://127.0.0.1:4517',
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it.each([
        ['another port', 'http://127.0.0.1:5173'],
        ['none', undefined],
        ['an opaque one', 'null'],
      ])('refuses pairing from %s as the origin', async (_name, origin) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'POST',
          host: '127.0.0.1:4517',
          url: '/api/pair',
          authorization: `Bearer ${TOKEN}`,
          origin,
        });

        // Assert
        expect(verdict).toBe('wrong-origin');
      });

      it('refuses pairing on a host that is not the office’s', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'POST',
          host: 'evil.example.com',
          url: '/api/pair',
          authorization: undefined,
          origin: 'http://127.0.0.1:4517',
        });

        // Assert
        expect(verdict).toBe('wrong-host');
      });

      it.each([['/API/pair'], ['/Api/Pair']])(
        'reads %s as the pairing route, whatever the case of its letters',
        async (url) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            method: 'POST',
            host: '127.0.0.1:4517',
            url,
            authorization: undefined,
            origin: 'http://127.0.0.1:5173',
          });

          // Assert
          expect(verdict).toBe('wrong-origin');
        },
      );

      it.each([
        ['GET', '/api/pair'],
        ['GET', '/api/pair/status'],
        ['POST', '/api/pair/status'],
        ['POST', '/api/pairs'],
      ])('keeps the token required for %s %s', async (method, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method,
          host: '127.0.0.1:4517',
          url,
          authorization: undefined,
          origin: 'http://127.0.0.1:4517',
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });
    });

    describe('error handling', () => {
      it.each([
        ['[::1].evil.example'],
        ['[::1]evil'],
        ['[::1]:'],
        ['[::1]:45x'],
        ['[::1'],
        ['localhost:evil'],
        ['localhost.evil.example'],
        ['127.0.0.1.evil.example'],
      ])('refuses the host %s, which only starts like this computer', async (host) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({ host, url: '/', authorization: undefined });

        // Assert
        expect(verdict).toBe('wrong-host');
      });

      it.each([['[::1]'], ['[::1]:4517'], ['localhost'], ['LOCALHOST:80'], ['127.0.0.1:4517']])(
        'says the host %s is this computer',
        async (host) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const loopback = guard.isLoopback(host);

          // Assert
          expect(loopback).toBe(true);
        },
      );

      it.each([['evil.example.com'], ['192.168.1.4:4517'], [undefined]])(
        'refuses the host %s',
        async (host) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({ host, url: '/', authorization: undefined });

          // Assert
          expect(verdict).toBe('wrong-host');
        },
      );

      it.each([
        [undefined, '/api/snapshot'],
        ['Bearer wrong-token!', '/api/snapshot'],
        ['Bearer short', '/api/snapshot'],
        ['Basic abc', '/api/snapshot?token=nope'],
      ])('refuses the api with authorization %s', async (authorization, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({ host: 'localhost', url, authorization });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each([
        ['a task’s tool key', 'tool-key-of-a-task-0123456789'],
        ['an event source’s secret', 'evs_a-source-secret'],
      ])('refuses %s on the command that makes an event source', async (_name, presented) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: '/api/commands/eventSources.create',
          authorization: `Bearer ${presented}`,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each([
        ['the wrong token', 'wrong'],
        ['the office token', TOKEN],
      ])(
        'refuses a raw file with %s in its path, even with the office token as a header',
        async (_name, inPath) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            method: 'GET',
            host: 'localhost',
            url: `/api/raw/${inPath}/floor-1/floor/README.md`,
            authorization: `Bearer ${TOKEN}`,
          });

          // Assert
          expect(verdict).toBe('unauthorized');
        },
      );

      it.each(['POST', 'PUT', 'DELETE', 'PATCH', undefined])(
        'refuses a raw file asked for with %s',
        async (method) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            method,
            host: 'localhost',
            url: `/api/raw/${RAW}/floor-1/floor/README.md`,
            authorization: undefined,
          });

          // Assert
          expect(verdict).toBe('unauthorized');
        },
      );

      it.each([
        ['a command', 'POST', '/api/commands/files.write'],
        ['the snapshot', 'GET', '/api/snapshot'],
        ['the raw token route', 'GET', '/api/raw-token'],
      ])('refuses the raw token as a bearer header on %s', async (_name, method, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method,
          host: 'localhost',
          url,
          authorization: `Bearer ${RAW}`,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each(['/api/events', '/api/browser?tabId=t1'])(
        'refuses the raw token in the address of the live socket %s',
        async (url) => {
          // Arrange
          const guard = await guardOn();
          const separator = url.includes('?') ? '&' : '?';

          // Act
          const verdict = await guard.check({
            host: 'localhost',
            url: `${url}${separator}token=${RAW}`,
            authorization: undefined,
            upgrade: 'websocket',
          });

          // Assert
          expect(verdict).toBe('unauthorized');
        },
      );

      it('refuses a socket opened on a raw file path', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: `/api/raw/${RAW}/floor-1/floor/index.html`,
          authorization: undefined,
          upgrade: 'websocket',
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each([
        ['upper case', '/API/snapshot'],
        ['mixed case', '/Api/snapshot'],
        ['an odd case', '/aPi/snapshot'],
        ['a trailing slash', '/api/snapshot/'],
        ['no slash after api', '/api'],
        ['only a slash after api', '/api/'],
        ['an encoded letter', '/%61pi/snapshot'],
        ['an encoded upper case letter', '/%41PI/snapshot'],
        ['an encoded slash', '/api%2Fsnapshot'],
        ['a doubled slash', '//api/snapshot'],
        ['a doubled slash inside', '/api//snapshot'],
        ['many slashes', '///api///snapshot'],
      ])('asks for the token on an API path written with %s', async (_name, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: '127.0.0.1:4517',
          url,
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each([['/API/snapshot'], ['/%61pi/snapshot'], ['//api/snapshot']])(
        'accepts the token on the API path %s',
        async (url) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            host: '127.0.0.1:4517',
            url,
            authorization: `Bearer ${TOKEN}`,
          });

          // Assert
          expect(verdict).toBe('allowed');
        },
      );

      it.each([
        ['upper case', `/API/RAW/${RAW}/floor-1/floor/index.html`],
        ['a doubled slash', `//api/raw/${RAW}/floor-1/floor/index.html`],
      ])('keeps the token’s own letters in a raw file path written with %s', async (_name, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'GET',
          host: 'localhost',
          url,
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('refuses a raw file asked for with the token of another floor or workspace', async () => {
        // Arrange
        const guard = await guardOn();
        const check = (floorId: string, workspaceId: string) =>
          guard.check({
            method: 'GET',
            host: 'localhost',
            url: `/api/raw/${RAW}/${floorId}/${workspaceId}/index.html`,
            authorization: undefined,
          });

        // Act
        const verdicts = await Promise.all([
          check('floor-2', 'floor'),
          check('floor-1', 'task-1'),
          check('floor-1', 'floor'),
        ]);

        // Assert
        expect(verdicts).toEqual(['unauthorized', 'unauthorized', 'allowed']);
      });

      it.each([
        [
          'a relative path out of the workspace',
          `/api/raw/${RAW}/floor-1/floor/../../../floor-2/floor/a.html`,
        ],
        [
          'a relative path into another floor',
          `/api/raw/${RAW}/floor-1/floor/../../floor-2/floor/a.html`,
        ],
        ['an escaped dot segment', `/api/raw/${RAW}/floor-1/floor/%2e%2e/%2E%2e/a.html`],
        ['an escaped slash and dots', `/api/raw/${RAW}/floor-1/floor/..%2F..%2Fa.html`],
        [
          'a dot segment before the raw route',
          `/api/floors/../raw/${RAW}/floor-1/floor/index.html`,
        ],
        [
          'an escaped dot segment before the raw route',
          `/api/floors/%2e%2e/raw/${RAW}/floor-1/floor/index.html`,
        ],
        ['a dot segment under the API', '/api/./snapshot'],
        [
          'a dot segment from outside the API into it',
          `/x/../api/raw/${RAW}/floor-1/floor/index.html`,
        ],
        [
          'a full address with a dot segment',
          `http://localhost/api/floors/../raw/${RAW}/floor-1/floor/index.html`,
        ],
      ])('refuses an API path with %s', async (_name, url) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'GET',
          host: 'localhost',
          url,
          authorization: `Bearer ${TOKEN}`,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each(['/api/raw', '/api/raw/', `/api/raw/${RAW}`, `/api/raw/${RAW}/floor-1`])(
        'refuses %s, which is no file of a workspace, even with the office token',
        async (url) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            method: 'GET',
            host: 'localhost',
            url,
            authorization: `Bearer ${TOKEN}`,
          });

          // Assert
          expect(verdict).toBe('unauthorized');
        },
      );

      it('lets a request line that names no path through, as it names no API path', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'OPTIONS',
          host: 'localhost',
          url: '*',
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('lets a page outside the API keep its dot segments', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'GET',
          host: 'localhost',
          url: '/assets/../index.html',
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('refuses a raw file whose token differs only in case', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          method: 'GET',
          host: 'localhost',
          url: `/API/raw/${RAW.toUpperCase()}/floor-1/floor/index.html`,
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it('asks for the token on an API path sent with its full address', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: '127.0.0.1:4517',
          url: 'http://127.0.0.1:4517/API/snapshot',
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it('reads a path with a broken escape as it is written', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: '/API/snapshot%zz',
          authorization: undefined,
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });

      it.each([
        ['another site', 'https://example.org'],
        ['another local port', 'http://127.0.0.1:9999'],
      ])('refuses a request that comes from %s, token or not', async (_name, origin) => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdicts = await Promise.all(
          ['/api/commands/tasks.create', '/api/events'].map((url) =>
            guard.check({
              method: 'POST',
              host: 'localhost',
              url: `${url}?token=${TOKEN}`,
              authorization: `Bearer ${TOKEN}`,
              origin,
            }),
          ),
        );

        // Assert
        expect(verdicts).toEqual(['wrong-origin', 'wrong-origin']);
      });

      it('lets the console’s own origin and a request without an origin through', async () => {
        // Arrange
        const guard = await guardOn();
        const request = {
          host: 'localhost',
          url: '/api/snapshot',
          authorization: `Bearer ${TOKEN}`,
        };

        // Act
        const verdicts = await Promise.all([
          guard.check({ ...request, origin: 'http://127.0.0.1:4517' }),
          guard.check(request),
        ]);

        // Assert
        expect(verdicts).toEqual(['allowed', 'allowed']);
      });

      it.each(['/api/snapshot', '/api/commands/tasks.create', '/api/EVENTS/more'])(
        'takes the token in the address only on the live sockets, not on %s',
        async (path) => {
          // Arrange
          const guard = await guardOn();

          // Act
          const verdict = await guard.check({
            host: 'localhost',
            url: `${path}?token=${TOKEN}`,
            authorization: undefined,
            upgrade: 'websocket',
          });

          // Assert
          expect(verdict).toBe('unauthorized');
        },
      );

      it('takes the token in the address on the browser view socket', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: `/api/browser?token=${TOKEN}&tabId=t1`,
          authorization: undefined,
          upgrade: 'websocket',
        });

        // Assert
        expect(verdict).toBe('allowed');
      });

      it('refuses a sandboxed page’s requests to the office, token or not', async () => {
        // Arrange
        const guard = await guardOn();

        // Act
        const verdict = await guard.check({
          host: 'localhost',
          url: '/api/snapshot',
          authorization: `Bearer ${TOKEN}`,
          origin: 'null',
        });

        // Assert
        expect(verdict).toBe('unauthorized');
      });
    });
  });
});
