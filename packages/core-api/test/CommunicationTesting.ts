import { Ok } from '@jsfsi-core/ts-crossplatform';
import {
  appConfigModuleSetup,
  createApp,
  createTestingApp,
  createTestingModule,
} from '@jsfsi-core/ts-nestjs';
import {
  type INestApplication,
  type LoggerService,
  type MiddlewareConsumer,
  Module,
  type NestMiddleware,
  type NestModule,
  type Provider,
  type Type,
} from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import request from 'supertest';

import { configOfficeModuleSetup } from '../src/app/office-configuration.service';

/** Keeps the expected logs (a 500 the catch-all filter reports) out of the test output. */
export const quietLogger: LoggerService = {
  log: () => undefined,
  error: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
  verbose: () => undefined,
  fatal: () => undefined,
};

export type CommunicationParts = {
  readonly controllers?: Type[];
  readonly providers?: Provider[];
  /** Applied to every route, as `AppModule` applies the request guard. */
  readonly middlewares?: Type<NestMiddleware>[];
};

function communicationModule({
  controllers = [],
  providers = [],
  middlewares = [],
}: CommunicationParts): Type {
  @Module({ imports: [appConfigModuleSetup(), configOfficeModuleSetup()], controllers, providers })
  class CommunicationTestModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
      if (middlewares.length > 0) consumer.apply(...middlewares).forRoutes('*');
    }
  }
  return CommunicationTestModule;
}

/** A small module of the communication classes under test, booted the way the office boots (`createApp`). */
export function communicationTestingApp(parts: CommunicationParts): Promise<INestApplication> {
  return createTestingApp(communicationModule(parts), { logger: quietLogger });
}

/** The same, listening on a free port with the WebSocket adapter `AppFactory` installs, for gateways. */
export async function communicationTestingServer(
  parts: CommunicationParts,
): Promise<INestApplication> {
  const testingModule = await createTestingModule(
    { logger: quietLogger },
    communicationModule(parts),
  );
  const existentApp = testingModule.createNestApplication();
  existentApp.useWebSocketAdapter(new WsAdapter(existentApp));
  const { app } = await createApp({ existentApp, existentLogger: quietLogger });
  await app.listen(0, '127.0.0.1');
  return app;
}

/** Runs a command through `POST /api/commands/<name>` and gives back the envelope it answered. */
export async function runCommand(
  app: INestApplication,
  name: string,
  body?: object,
): Promise<unknown> {
  const post = request(app.getHttpServer()).post(`/api/commands/${name}`);
  const response = body === undefined ? await post : await post.send(body);
  expect(response.status).toBe(200);
  return response.body;
}

/** What a faked service call gives back, so a test sees it reach the client untouched. */
export const SERVICE_VALUE = { done: true };

/** A service method that answers `SERVICE_VALUE`. */
export const answering = () => vi.fn().mockReturnValue(Ok(SERVICE_VALUE));

/**
 * A command that hands its input to one service call and answers what it gave back: its name, the body sent, the faked
 * method, the arguments it gets, and the value the client reads (`SERVICE_VALUE` unless given).
 */
export type PassThroughCommand = readonly [
  name: string,
  body: object,
  method: () => (...args: never[]) => unknown,
  args: readonly unknown[],
  value?: unknown,
];

/** One `describe` per pass-through command: it calls its service with the input and answers with the result. */
export function describePassThroughCommands(
  app: () => INestApplication,
  commands: readonly PassThroughCommand[],
): void {
  for (const [name, body, method, args, value = SERVICE_VALUE] of commands) {
    describe(`#${name}`, () => {
      describe('happy path', () => {
        it('hands the input to its service and answers with what it gave back', async () => {
          // Act
          const result = await runCommand(app(), name, body);

          // Assert
          expect({ result, calls: vi.mocked(method()).mock.calls }).toEqual({
            result: { ok: true, value },
            calls: [args],
          });
        });
      });
    });
  }
}
