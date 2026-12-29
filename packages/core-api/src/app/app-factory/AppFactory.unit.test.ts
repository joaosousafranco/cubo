import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { APP_CONFIG_TOKEN } from '@jsfsi-core/ts-nestjs';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestFactoryStatic } from '@nestjs/core/nest-factory';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import type { Request, Response } from 'express';

import { quietLogger } from '../../../test/CommunicationTesting';
import type { EventIngress } from '../../communication/middlewares/event-ingress/EventIngress';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { OFFICE_CONFIG_TOKEN } from '../office-configuration.service';
import { OfficeLifecycle } from '../office-lifecycle/OfficeLifecycle';
import {
  AppFactory,
  CONNECTIONS_CHECK_MS,
  HEADERS_TIMEOUT_MS,
  type OfficeProcess,
} from './AppFactory';

class AppModule {}

type Door = (request: Request, response: Response) => void;

type Setup = {
  readonly start?: OfficeLifecycle['start'];
  readonly listen?: () => Promise<unknown>;
};

function factory({
  start = async () => Ok(undefined),
  listen = async () => undefined,
}: Setup = {}) {
  const calls: string[] = [];
  const listeners = new Map<string, Array<() => void>>();
  const runtime: OfficeProcess = {
    on: vi.fn((event: string, listener: () => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    }),
    exit: vi.fn((code: number) => {
      calls.push(`exit ${code}`);
    }),
    say: vi.fn((text: string) => {
      calls.push(`say ${text}`);
    }),
    complain: vi.fn((text: string) => {
      calls.push(`complain ${text}`);
    }),
  };
  const lifecycle = mock<OfficeLifecycle>({
    start: vi.fn(start),
    stop: vi.fn(async () => {
      calls.push('stop');
    }),
    interrupt: vi.fn(async () => {
      calls.push('interrupt');
    }),
    problem: vi.fn(() => 'Cubo cannot use its data folder.'),
    listening: vi.fn(() => [
      'Cubo is running at http://127.0.0.1:4517/#pair=t',
      'Remote access is on.',
    ]),
  });
  const config = new ConfigService({
    [APP_CONFIG_TOKEN]: { APP_PORT: 4517 },
    [OFFICE_CONFIG_TOKEN]: { CUBO_HOST: '127.0.0.1' },
  });
  const app = mock<INestApplication>({
    get: vi.fn((token: unknown) => (token === OfficeLifecycle ? lifecycle : config)),
    listen: vi.fn(listen),
    close: vi.fn(async () => {
      calls.push('close');
    }),
  });
  let door: Door | undefined;
  const ingress = mock<EventIngress>({ handle: vi.fn(async () => undefined) });
  const server = { headersTimeout: 60_000, connectionsCheckingInterval: 30_000 };
  const existentApp = mock<NestExpressApplication>({
    getHttpServer: vi.fn(() => server),
    disable: vi.fn(),
    useWebSocketAdapter: vi.fn(),
    use: vi.fn((_path: string, handler: Door) => {
      door = handler;
    }),
    get: vi.fn(() => ingress),
  });
  const nestFactory = mock<NestFactoryStatic>({ create: vi.fn(async () => existentApp) });
  const setUpApp = vi.fn(async () => ({ app, logger: quietLogger }));
  const emit = (event: string): void => {
    for (const listener of listeners.get(event) ?? []) listener();
  };
  return {
    appFactory: new AppFactory(nestFactory, setUpApp, runtime),
    calls,
    runtime,
    lifecycle,
    app,
    existentApp,
    server,
    ingress,
    mounted: (): Door => door!,
    nestFactory,
    setUpApp,
    emit,
  };
}

describe('AppFactory', () => {
  describe('happy path', () => {
    it('creates the Nest app without raw bodies or the Express banner, on plain WebSockets, through createApp', async () => {
      // Arrange
      const { appFactory, app, existentApp, nestFactory, setUpApp } = factory();

      // Act
      const created = await appFactory.create({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect({
        created,
        create: vi.mocked(nestFactory.create).mock.calls,
        disable: vi.mocked(existentApp.disable).mock.calls,
        adapter: vi.mocked(existentApp.useWebSocketAdapter).mock.calls[0]?.[0] instanceof WsAdapter,
        setUp: setUpApp.mock.calls,
      }).toEqual({
        created: app,
        create: [
          [AppModule, { rawBody: false, bodyParser: false, bufferLogs: true, logger: quietLogger }],
        ],
        disable: [['x-powered-by']],
        adapter: true,
        setUp: [[{ existentApp, existentLogger: quietLogger }]],
      });
    });

    it('gives a connection about ten seconds to send its headers, and looks for slow ones every second', async () => {
      // Arrange
      const { appFactory, server } = factory();

      // Act
      await appFactory.create({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect(server).toEqual({
        headersTimeout: HEADERS_TIMEOUT_MS,
        connectionsCheckingInterval: CONNECTIONS_CHECK_MS,
      });
      expect([HEADERS_TIMEOUT_MS, CONNECTIONS_CHECK_MS]).toEqual([10_000, 1_000]);
    });

    it('mounts the event door on /events ahead of createApp, so no other route or parser sees an event', async () => {
      // Arrange
      const { appFactory, existentApp, setUpApp } = factory();

      // Act
      await appFactory.create({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect({
        path: vi.mocked(existentApp.use).mock.calls[0]?.[0],
        before:
          vi.mocked(existentApp.use).mock.invocationCallOrder[0]! <
          setUpApp.mock.invocationCallOrder[0]!,
      }).toEqual({ path: '/events', before: true });
    });

    it('hands each event request to the ingress', async () => {
      // Arrange
      const { appFactory, mounted, ingress } = factory();
      await appFactory.create({ appModule: AppModule, logger: quietLogger });
      const request = mock<Request>({ destroy: vi.fn() });
      const response = mock<Response>({});

      // Act
      mounted()(request, response);

      // Assert
      expect(vi.mocked(ingress.handle).mock.calls).toEqual([[request, response]]);
    });

    it('ends the connection of a request the ingress could not answer', async () => {
      // Arrange
      const { appFactory, mounted, ingress } = factory();
      vi.mocked(ingress.handle).mockRejectedValue(new Error('boom'));
      await appFactory.create({ appModule: AppModule, logger: quietLogger });
      const request = mock<Request>({ destroy: vi.fn() });

      // Act
      mounted()(request, mock<Response>({}));
      await vi.waitFor(() => expect(request.destroy).toHaveBeenCalledOnce());

      // Assert
      expect(request.destroy).toHaveBeenCalledOnce();
    });

    it('starts the office, listens on its host and port and prints where it runs', async () => {
      // Arrange
      const { appFactory, app, calls, lifecycle } = factory();

      // Act
      const started = await appFactory.start({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect({
        started,
        listen: vi.mocked(app.listen).mock.calls,
        listening: vi.mocked(lifecycle.listening).mock.calls,
        calls,
      }).toEqual({
        started: app,
        listen: [[4517, '127.0.0.1']],
        listening: [[{ host: '127.0.0.1', port: 4517 }]],
        calls: ['say Cubo is running at http://127.0.0.1:4517/#pair=t', 'say Remote access is on.'],
      });
    });

    it.each(['SIGINT', 'SIGTERM', 'disconnect'])(
      'stops the office on %s: says so, closes, stops and exits 0',
      async (event) => {
        // Arrange
        const { appFactory, calls, runtime, emit } = factory();
        await appFactory.start({ appModule: AppModule, logger: quietLogger });
        calls.length = 0;

        // Act
        emit(event);
        await vi.waitFor(() => expect(runtime.exit).toHaveBeenCalled());

        // Assert
        expect(calls).toEqual(['say Stopping Cubo…', 'interrupt', 'close', 'stop', 'exit 0']);
      },
    );

    it('shuts down only once however many signals arrive', async () => {
      // Arrange
      const { appFactory, calls, runtime, emit } = factory();
      await appFactory.start({ appModule: AppModule, logger: quietLogger });
      calls.length = 0;

      // Act
      emit('SIGINT');
      emit('SIGTERM');
      emit('disconnect');
      await vi.waitFor(() => expect(runtime.exit).toHaveBeenCalled());

      // Assert
      expect(calls).toEqual(['say Stopping Cubo…', 'interrupt', 'close', 'stop', 'exit 0']);
    });
  });

  describe('error handling', () => {
    it('says what to do about the data folder and exits 1 when the office cannot start', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('EACCES'));
      const { appFactory, app, calls, lifecycle } = factory({ start: async () => Fail(failure) });

      // Act
      const started = await appFactory.start({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect({
        started,
        problem: vi.mocked(lifecycle.problem).mock.calls,
        listened: vi.mocked(app.listen).mock.calls.length,
        calls,
      }).toEqual({
        started: undefined,
        problem: [[failure]],
        listened: 0,
        calls: ['complain Cubo cannot use its data folder.', 'exit 1'],
      });
    });

    it('says why it could not listen, stops the office and exits 1', async () => {
      // Arrange
      const { appFactory, calls, runtime } = factory({
        listen: () => Promise.reject(new Error('EADDRINUSE')),
      });

      // Act
      const started = await appFactory.start({ appModule: AppModule, logger: quietLogger });

      // Assert
      expect({ started, calls, listeners: vi.mocked(runtime.on).mock.calls.length }).toEqual({
        started: undefined,
        calls: [
          'complain Cubo could not listen on 127.0.0.1:4517: Error: EADDRINUSE',
          'stop',
          'exit 1',
        ],
        listeners: 0,
      });
    });
  });
});
