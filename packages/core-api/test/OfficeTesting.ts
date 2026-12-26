import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { CommandResult } from '@cubo/contract/contract/Commands';
import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { createApp, createTestingModule } from '@jsfsi-core/ts-nestjs';
import type { Abstract, INestApplication, Type } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import type { Request, Response } from 'express';
import request from 'supertest';
import { vi } from 'vitest';
import { WebSocket } from 'ws';
import type { z } from 'zod';

import { AccessTokenFile } from '../src/adapters/access-token-file/AccessTokenFile';
import { AppModule } from '../src/app/app.module';
import { OfficeLifecycle } from '../src/app/office-lifecycle/OfficeLifecycle';
import { OfficeEventHub } from '../src/communication/gateways/events/OfficeEventHub';
import { EventIngress } from '../src/communication/middlewares/event-ingress/EventIngress';
import { ConsoleOrigins } from '../src/domain/models/ConsoleOrigins';
import type { Task } from '../src/domain/models/Task';
import { ConsoleLinkChannel } from '../src/domain/ports/ConsoleLinkChannel';
import { TestBrowsers } from '../src/domain/ports/TestBrowsers';
import { ConsolePairing } from '../src/domain/services/console-pairing/ConsolePairing';
import { TasksService } from '../src/domain/services/tasks-service/TasksService';
import { quietLogger } from './CommunicationTesting';
import { FakeConsoleLinkChannel } from './FakeConsoleLinkChannel';
import { FakeTestBrowsers } from './FakeTestBrowsers';

function portOf(address: AddressInfo | string | null): number {
  return typeof address === 'object' && address ? address.port : 0;
}

/** The fake ACP agent every end-to-end test runs, never a real one or this computer's credentials. */
/** The port a console is said to be served from when the office does not listen: nothing opens it. */
const UNBOUND_PORT = 4599;

export const FAKE_AGENT = join(__dirname, 'fixtures/fake-acp-agent.mts');

/** What `harnesses.create` takes to run the fake agent, with the environment it reads. */
export function fakeHarness(name: string, env?: Record<string, string>): object {
  return {
    name,
    command: process.execPath,
    args: [FAKE_AGENT],
    ...(env ? { env } : {}),
  };
}

/** The value of a command that succeeded, in the shape the test expects; a failure ends the test with its reason. */
export function valueIn<T>(result: CommandResult, schema: z.ZodType<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return schema.parse(result.value);
}

/**
 * The whole office as `main` boots it (the real `AppModule` with the WebSocket adapter `AppFactory` installs), on a data
 * folder of its own, driven over HTTP with its token the way the console drives it.
 */
export class OfficeTesting {
  private app: INestApplication | undefined;
  private token = '';
  private port = 0;
  private key: string | undefined;
  /** What the office printed when it began listening (`start({ listen: true })`). */
  startupLines: string[] = [];
  private started = false;
  /** The channel the person asks for a new console link on, for the test to ask on. */
  readonly consoleLinks = new FakeConsoleLinkChannel();

  private constructor(
    readonly dataDir: string,
    private readonly projectDir: string,
  ) {}

  /** A fresh, empty data folder, and a `project` folder beside it for floors; the office is not booted yet. */
  static async create(): Promise<OfficeTesting> {
    const dataDir = await mkdtemp(join(tmpdir(), 'cubo-office-'));
    const projectDir = await mkdtemp(join(tmpdir(), 'cubo-project-'));
    return new OfficeTesting(dataDir, projectDir);
  }

  /** Where the listening office is, for a request that is not the console's: a sender of events. */
  get address(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** A folder a floor can open. */
  get project(): string {
    return this.projectDir;
  }

  /** Boots the office on its data folder and starts it; `listen` also serves it on a free loopback port. */
  async start({ listen = false }: { listen?: boolean } = {}): Promise<void> {
    // Files share a worker's process: the variable is put back when the file ends (test/test.setup.ts)
    vi.stubEnv('CUBO_DATA_DIR', this.dataDir);
    const testingModule = await createTestingModule(
      // A person of a type that tests in a browser would start this computer's Chrome, whose launch (and, when it hangs, its
      // 15 s wait) belongs to no test of the office: only the Chrome e2e test, through FloorBrowsers, runs the real one.
      {
        logger: quietLogger,
        providers: [
          { type: TestBrowsers, value: new FakeTestBrowsers() },
          // The office under test is not a person's process: nobody asks it for a link over this test's own channel.
          { type: ConsoleLinkChannel, value: this.consoleLinks },
        ],
      },
      AppModule,
    );
    // Without Nest's own body parsers, as `AppFactory` creates the office: only `createApp`'s JSON parser reads a body.
    const existentApp = testingModule.createNestApplication({ bodyParser: false });
    existentApp.useWebSocketAdapter(new WsAdapter(existentApp));
    // The event door stands ahead of the rest, as `AppFactory` mounts it.
    existentApp.use('/events', (incoming: Request, outgoing: Response) => {
      existentApp
        .get(EventIngress)
        .handle(incoming, outgoing)
        .catch(() => incoming.destroy());
    });
    const { app } = await createApp({ existentApp, existentLogger: quietLogger });
    this.app = app;
    const lifecycle = app.get(OfficeLifecycle);
    const [, failure] = await lifecycle.start();
    if (failure) throw failure;
    this.started = true;
    this.token = await app.get(AccessTokenFile).token();
    if (listen) {
      await app.listen(0, '127.0.0.1');
      const server: Server = app.getHttpServer();
      this.port = portOf(server.address());
      this.startupLines = lifecycle.listening({ host: '127.0.0.1', port: this.port });
    } else {
      // Nothing listens, but a request still comes from a page of the console's origin, so the guard has one to compare.
      app.get(ConsoleOrigins).listen({ host: '127.0.0.1', port: UNBOUND_PORT }, false);
      await app.init();
    }
  }

  /** Stops the office (closing the app first, as `AppFactory` does); it may be started again on the same folder. */
  async stop(): Promise<void> {
    const app = this.app;
    this.app = undefined;
    if (!app) return;
    // A connection a request left open would hold `close` for seconds, as a server waits out its keep-alive.
    app.getHttpServer().closeAllConnections();
    await app.close();
    if (this.started) await app.get(OfficeLifecycle).stop();
    this.started = false;
    this.key = undefined;
  }

  /**
   * Stops the office and removes its data folder. Work a turn's end started (its checks, reading the worktree with git)
   * may still be writing in the project's `.git` for a moment, so the removal retries rather than fail on a folder that
   * filled up meanwhile.
   */
  async dispose(): Promise<void> {
    await this.stop();
    const again = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
    await rm(this.dataDir, again);
    await rm(this.projectDir, again);
  }

  /** A provider of the running office, to read it or spy on it. */
  get<T>(type: Type<T> | Abstract<T>): T {
    return this.running().get(type);
  }

  /** The office's own token, which only a paired console is given. */
  get accessToken(): string {
    return this.token;
  }

  /** The origin the console is served from on this office's port. */
  get consoleOrigin(): string {
    return `http://127.0.0.1:${this.port || UNBOUND_PORT}`;
  }

  /** A key this office holds, as a console paired with it has one: made when asked for the first time since it started. */
  get consoleKey(): string {
    if (this.key === undefined) {
      const pairing = this.get(ConsolePairing);
      const [paired] = pairing.exchange(pairing.mintCode());
      this.key = paired!.key;
    }
    return this.key;
  }

  /** What `POST /api/pair` answers for a code, with no token, as a page of `origin` (the console's by default, none for `null`) sends it. */
  async pair(code: string, origin: string | null = this.consoleOrigin) {
    const call = request(this.running().getHttpServer()).post('/api/pair');
    const response = await (origin === null ? call : call.set('Origin', origin)).send({
      code,
    });
    return { status: response.status, body: response.body };
  }

  /** Runs a command as a paired console does, through `POST /api/commands/<name>`, and gives back the envelope it answered. */
  async run(name: string, body?: object): Promise<CommandResult> {
    const response = await this.api()
      .post(`/api/commands/${name}`)
      .set({ 'Cubo-Console-Key': this.consoleKey, Origin: this.consoleOrigin })
      .send(body ?? {});
    expect(response.status).toBe(200);
    return response.body;
  }

  /** Runs a command with the office's token alone, as anything that can read the token's file could: what `POST` answers, with its status. */
  async runWithToken(
    name: string,
    body?: object,
  ): Promise<{ status: number; body: CommandResult }> {
    const response = await this.api()
      .post(`/api/commands/${name}`)
      .send(body ?? {});
    return { status: response.status, body: response.body };
  }

  /** Posts `body` to a command as a paired console, but as `contentType` and as it is written, not as JSON: what the office answers, with its status. */
  async runAs(
    contentType: string,
    name: string,
    body: string,
  ): Promise<{ status: number; body: CommandResult }> {
    const response = await this.api()
      .post(`/api/commands/${name}`)
      .set({
        'Cubo-Console-Key': this.consoleKey,
        Origin: this.consoleOrigin,
        'Content-Type': contentType,
      })
      .send(body);
    return { status: response.status, body: response.body };
  }

  /** Whether the office says it holds `key`, asked with the token as a console asks. */
  async holdsKey(key: string): Promise<boolean> {
    const response = await this.api().get('/api/pair/status').set('Cubo-Console-Key', key);
    return response.body.paired;
  }

  /** Runs a command as a console that holds `key` does (it may be one the office no longer holds). */
  async runWithKey(
    key: string,
    name: string,
    body?: object,
  ): Promise<{ status: number; body: CommandResult }> {
    const response = await this.api()
      .post(`/api/commands/${name}`)
      .set({ 'Cubo-Console-Key': key, Origin: this.consoleOrigin })
      .send(body ?? {});
    return { status: response.status, body: response.body };
  }

  /** The files under the office's data folder whose text holds `text`, relative to it. */
  async filesHolding(text: string): Promise<string[]> {
    const entries = await readdir(this.dataDir, { recursive: true, withFileTypes: true });
    const holding: string[] = [];
    for (const entry of entries.filter((one) => one.isFile())) {
      const path = join(entry.parentPath, entry.name);
      // A file the office writes by renaming a temporary one may be gone by the time it is read.
      const content = await readFile(path, 'utf8').catch(() => '');
      if (content.includes(text)) holding.push(relative(this.dataDir, path));
    }
    return holding.sort();
  }

  /**
   * Opens a WebSocket of the listening office (`start({ listen: true })`) on `path`, with its token unless `withToken` is
   * false, sends `first` once open, and gives how the office closed it.
   */
  socketClosed(
    path: string,
    { withToken = true, first }: { withToken?: boolean; first?: object } = {},
  ): Promise<{ readonly code: number; readonly reason: string }> {
    const url = `ws://127.0.0.1:${this.port}${path}${withToken ? `&token=${this.token}` : ''}`;
    const socket = new WebSocket(url);
    socket.on('open', () => first && socket.send(JSON.stringify(first)));
    return new Promise((resolve) =>
      socket.on('close', (code, reason) => resolve({ code, reason: String(reason) })),
    );
  }

  /** Opens a WebSocket of the listening office (`start({ listen: true })`) on `path`, with its token, once it is open. */
  async socket(path: string): Promise<WebSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${this.port}${path}&token=${this.token}`);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    return socket;
  }

  async snapshot(): Promise<OfficeSnapshot> {
    const response = await this.api().get('/api/snapshot');
    expect(response.status).toBe(200);
    return response.body;
  }

  /** What an HTTP read of the office answers, as the console asks for it. */
  async read(path: string): Promise<unknown> {
    const response = await this.api().get(path);
    expect(response.status).toBe(200);
    return response.body;
  }

  async transcript(taskId: string): Promise<readonly TranscriptEntry[]> {
    const response = await this.api().get(`/api/tasks/${taskId}/transcript`);
    expect(response.status).toBe(200);
    return response.body;
  }

  /** The office's own record of a task, with what its view leaves out. */
  task(taskId: string): Task | undefined {
    return this.get(TasksService)
      .list()
      .find((task) => task.id === taskId);
  }

  tasks(): readonly Task[] {
    return this.get(TasksService).list();
  }

  /** Every event the office sends from now on. */
  events(): ServerEvent[] {
    const events: ServerEvent[] = [];
    this.get(OfficeEventHub).subscribe((event) => events.push(event));
    return events;
  }

  /**
   * Resolves once `holds` is true, checked now and again after each event the office sends, so it waits on the office's own
   * signal and never on the clock. A condition that never comes true ends the test at its time limit.
   */
  untilEvent(holds: () => boolean | Promise<boolean>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let checking = false;
      let again = false;
      let done = false;
      const stop = this.get(OfficeEventHub).subscribe(() => void check());
      const check = async (): Promise<void> => {
        if (done) return;
        if (checking) {
          again = true;
          return;
        }
        checking = true;
        try {
          do {
            again = false;
            if (await holds()) {
              done = true;
              stop();
              resolve();
              return;
            }
          } while (again);
        } catch (error) {
          done = true;
          stop();
          reject(error);
        } finally {
          checking = false;
        }
      };
      void check();
    });
  }

  /** Sends what the hub is batching now. */
  flushEvents(): Promise<void> {
    return this.get(OfficeEventHub).flush();
  }

  private api() {
    const app = this.running();
    const token = this.token;
    const agent = request(app.getHttpServer());
    return {
      get: (path: string) => agent.get(path).set('Authorization', `Bearer ${token}`),
      post: (path: string) => agent.post(path).set('Authorization', `Bearer ${token}`),
    };
  }

  private running(): INestApplication {
    if (!this.app) throw new Error('The office is not running.');
    return this.app;
  }
}
