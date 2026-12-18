import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { ConsoleController } from './console.controller';

let consoleBuild = '';

/** The console's build in a folder of the test's own. */
class BuiltConsoleController extends ConsoleController {
  protected override consoleFolder(): string {
    return consoleBuild;
  }
}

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
        app = await communicationTestingApp({ controllers: [BuiltConsoleController] });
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

      it.each([['/tasks/task-1'], ['/']])(
        'serves the page for %s so the console can route it',
        async (url) => {
          // Act
          const response = await request(app.getHttpServer()).get(url);

          // Assert
          expect({ status: response.status, body: response.text }).toEqual({
            status: 200,
            body: '<html>office</html>',
          });
        },
      );
    });

    describe('error handling', () => {
      describe('with the console built', () => {
        beforeEach(async () => {
          app = await communicationTestingApp({ controllers: [BuiltConsoleController] });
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
        ['a console built in its test folder', BuiltConsoleController],
        ['the console beside core-api', ConsoleController],
      ])(
        'answers not found for every address in dev, where Vite serves %s',
        async (_case, controller) => {
          // Arrange
          vi.stubEnv('CUBO_DEV', 'true');
          app = await communicationTestingApp({ controllers: [controller] });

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
        app = await communicationTestingApp({ controllers: [BuiltConsoleController] });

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
