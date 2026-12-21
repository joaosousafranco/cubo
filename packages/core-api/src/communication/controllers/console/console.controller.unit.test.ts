import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { ConsoleBundle } from '../../../adapters/console-bundle/ConsoleBundle';
import { ConsoleBuild } from '../../../domain/ports/ConsoleBuild';
import { ConsoleController } from './console.controller';

let consoleBuild = '';

/** The console's build in a folder of the test's own. */
class BuiltConsole extends ConsoleBundle {
  protected override consoleFolder(): string {
    return consoleBuild;
  }
}

const BUILT = [{ provide: ConsoleBuild, useClass: BuiltConsole }];
const BESIDE_CORE_API = [{ provide: ConsoleBuild, useClass: ConsoleBundle }];

describe('ConsoleController', () => {
  let app: INestApplication;

  beforeEach(async () => {
    consoleBuild = await mkdtemp(join(tmpdir(), 'cubo-console-'));
    await mkdir(join(consoleBuild, 'assets'));
    await writeFile(join(consoleBuild, 'index.html'), '<html>office</html>');
    await writeFile(join(consoleBuild, 'assets', 'app.js'), 'console.log(1)');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
    await rm(consoleBuild, { recursive: true, force: true });
  });

  describe('#serve', () => {
    describe('happy path', () => {
      beforeEach(async () => {
        app = await communicationTestingApp({
          controllers: [ConsoleController],
          providers: BUILT,
        });
      });

      it('serves the built files', async () => {
        // Act
        const response = await request(app.getHttpServer()).get('/assets/app.js');

        // Assert
        expect({ status: response.status, body: response.text }).toEqual({
          status: 200,
          body: 'console.log(1)',
        });
      });

      it('answers a HEAD for a built file with its headers', async () => {
        // Act
        const response = await request(app.getHttpServer()).head('/assets/app.js');

        // Assert
        expect({ status: response.status, length: response.headers['content-length'] }).toEqual({
          status: 200,
          length: String('console.log(1)'.length),
        });
      });

      it.each([['/tasks/task-1'], ['/'], ['/index.html']])(
        'serves the page, naming its build, for %s so the console can route it',
        async (url) => {
          // Act
          const response = await request(app.getHttpServer()).get(url);

          // Assert
          expect({
            status: response.status,
            type: response.type,
            cache: response.headers['cache-control'],
            named: /^<meta name="cubo-build" content="[0-9a-f]{16}" \/><html>office<\/html>$/.test(
              response.text,
            ),
          }).toEqual({ status: 200, type: 'text/html', cache: 'no-cache', named: true });
        },
      );
    });

    describe('error handling', () => {
      describe('with the console built', () => {
        beforeEach(async () => {
          app = await communicationTestingApp({
            controllers: [ConsoleController],
            providers: BUILT,
          });
        });

        it.each([
          ['a missing file instead of the page', 'get', '/assets/old-build.js?v=1'],
          ['unknown api paths', 'get', '/api/nothing'],
          ['other methods', 'delete', '/tasks'],
          ['a path that climbs out of the build', 'get', '/assets/..%2F..%2Fsecret.txt'],
        ] as const)('answers not found for %s', async (_case, method, url) => {
          // Act
          const response = await request(app.getHttpServer())[method](url);

          // Assert
          expect({ status: response.status, body: response.body }).toEqual({
            status: 404,
            body: { name: 'NotFoundFailure' },
          });
        });
      });

      it.each([
        ['a console built in its test folder', BUILT],
        ['the console beside core-api', BESIDE_CORE_API],
      ])(
        'answers not found for every address in dev, where Vite serves %s',
        async (_case, providers) => {
          // Arrange
          vi.stubEnv('CUBO_DEV', 'true');
          app = await communicationTestingApp({ controllers: [ConsoleController], providers });

          // Act
          const response = await request(app.getHttpServer()).get('/tasks/task-1');

          // Assert
          expect({ status: response.status, body: response.body }).toEqual({
            status: 404,
            body: { name: 'NotFoundFailure' },
          });
        },
      );

      it('answers not found when the console was never built', async () => {
        // Arrange
        await rm(join(consoleBuild, 'index.html'));
        app = await communicationTestingApp({ controllers: [ConsoleController], providers: BUILT });

        // Act
        const response = await request(app.getHttpServer()).get('/somewhere');

        // Assert
        expect({ status: response.status, body: response.body }).toEqual({
          status: 404,
          body: { name: 'NotFoundFailure' },
        });
      });
    });
  });
});
