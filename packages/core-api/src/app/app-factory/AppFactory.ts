import { APP_CONFIG_TOKEN, type AppConfig, type createApp } from '@jsfsi-core/ts-nestjs';
import type { INestApplication, LoggerService, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestFactoryStatic } from '@nestjs/core/nest-factory';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import type { Request, Response } from 'express';
import { EventIngress } from '../../communication/middlewares/event-ingress/EventIngress';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../office-configuration.service';
import { OfficeLifecycle } from '../office-lifecycle/OfficeLifecycle';

type CreateApp = typeof createApp;

/** The process the office runs in: its signals, the desktop app's channel, its exit and what it prints. */
export type OfficeProcess = {
  on(event: NodeJS.Signals | 'disconnect', listener: () => void): unknown;
  exit(code: number): void;
  say(text: string): void;
  complain(text: string): void;
};

type AppStart = {
  appModule: Type<unknown>;
  logger: LoggerService;
};

/** A connection has this long to send its headers, whatever it asks for; Node's own default holds a slow one for a minute. */
export const HEADERS_TIMEOUT_MS = 10_000;
/** How often the server looks for connections past that time: Node's default of 30 s would hold one for up to 40 s. */
export const CONNECTIONS_CHECK_MS = 1_000;

const SHUTDOWN_SIGNALS: Array<NodeJS.Signals> = ['SIGINT', 'SIGTERM'];

// Builds the office the way @jsfsi-core/ts-nestjs's `bootstrap()` does (its CORS, body limits and catch-all
// filter, through `createApp`), but creates the Nest app itself: request bodies are never kept raw, no answer
// advertises Express, and the event stream runs on plain WebSockets.
export class AppFactory {
  constructor(
    private readonly nestFactory: NestFactoryStatic,
    private readonly setUpApp: CreateApp,
    private readonly runtime: OfficeProcess,
  ) {}

  async create({ appModule, logger }: AppStart): Promise<INestApplication> {
    const existentApp = await this.nestFactory.create<NestExpressApplication>(appModule, {
      rawBody: false,
      // Commands are JSON only: no form body is ever parsed (`createApp` adds the JSON parser).
      bodyParser: false,
      bufferLogs: true,
      logger,
    });
    existentApp.disable('x-powered-by');
    const server = existentApp.getHttpServer();
    server.headersTimeout = HEADERS_TIMEOUT_MS;
    // Node reads this when the server starts to listen, but its typings leave it out.
    Object.assign(server, { connectionsCheckingInterval: CONNECTIONS_CHECK_MS });
    existentApp.useWebSocketAdapter(new WsAdapter(existentApp));
    // Events come in at their own door, ahead of the rest: none of the office's routes, CORS or body parsers touch them.
    existentApp.use('/events', (request: Request, response: Response) => {
      existentApp
        .get(EventIngress)
        .handle(request, response)
        .catch(() => request.destroy());
    });
    const { app } = await this.setUpApp({ existentApp, existentLogger: logger });

    return app;
  }

  async start({ appModule, logger }: AppStart): Promise<INestApplication | undefined> {
    const app = await this.create({ appModule, logger });
    const office = app.get(OfficeLifecycle);
    const config = app.get(ConfigService);
    const { APP_PORT } = config.get<AppConfig>(APP_CONFIG_TOKEN)!;
    const { CUBO_HOST } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;

    // A data folder the account may not use stops the office with what to do about it, never a stack trace.
    const [, startFailure] = await office.start();
    if (startFailure) {
      this.runtime.complain(office.problem(startFailure));
      this.runtime.exit(1);
      return undefined;
    }

    const listening = await app.listen(APP_PORT, CUBO_HOST).then(
      () => true,
      (error: unknown) => {
        this.runtime.complain(
          `Cubo could not listen on ${CUBO_HOST}:${APP_PORT}: ${String(error)}`,
        );
        return false;
      },
    );
    if (!listening) {
      await office.stop();
      this.runtime.exit(1);
      return undefined;
    }

    for (const line of office.listening({ host: CUBO_HOST, port: APP_PORT })) {
      this.runtime.say(line);
    }

    let stopping = false;
    const stop = (): void => {
      if (stopping) return;
      stopping = true;
      void this.shutDown(app);
    };
    for (const signal of SHUTDOWN_SIGNALS) this.runtime.on(signal, stop);
    // Started by the desktop app: it lets go of this channel to stop the office, the same way on every OS.
    this.runtime.on('disconnect', stop);

    return app;
  }

  private async shutDown(app: INestApplication): Promise<void> {
    this.runtime.say('Stopping Cubo…');
    const office = app.get(OfficeLifecycle);
    await office.interrupt();
    await app.close();
    await office.stop();
    this.runtime.exit(0);
  }
}
