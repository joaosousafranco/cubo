import { homedir } from 'node:os';

import * as acp from '@agentclientprotocol/sdk';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentTerminals } from '../../domain/ports/AgentRuntime';

import { explainFailure } from './ACPErrors';
import { ACPRequestFailure } from './ACPRequestFailure';
import { terminalOutputFrom, terminalRunFrom } from './ACPTranslation';
import { AgentProcess, describeExit, type LaunchCommand } from './AgentProcess';

export type SessionHandlers = {
  onUpdate(update: acp.SessionUpdate): void;
  /** Left out, the agent's permission requests are cancelled. */
  onPermission?(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse>;
  /** Left out, the agent's questions are declined. */
  onElicitation?(params: acp.CreateElicitationRequest): Promise<acp.CreateElicitationResponse>;
  /** Where the session's commands run; a session without terminals is refused them. */
  readonly terminals?: AgentTerminals;
};

type Call<T> = Promise<Result<T, ACPRequestFailure>>;

type Routing = {
  readonly handlers: Map<string, SessionHandlers>;
  readonly muted: Set<string>;
  /** Updates for a session nobody listens to yet, such as the commands an agent sends as the session opens. */
  readonly early: Map<string, acp.SessionUpdate[]>;
  /** Sessions the office stopped listening to: what the agent still sends them is dropped, until one is opened again. */
  readonly detached: Set<string>;
};

/** At most this many updates wait for a session's handler. */
const MAX_EARLY_UPDATES = 50;

function route(routing: Routing, sessionId: string, update: acp.SessionUpdate): void {
  if (routing.muted.has(sessionId) || routing.detached.has(sessionId)) return;
  const handlers = routing.handlers.get(sessionId);
  if (handlers) {
    handlers.onUpdate(update);
    return;
  }
  const waiting = routing.early.get(sessionId) ?? [];
  routing.early.set(sessionId, [...waiting, update].slice(-MAX_EARLY_UPDATES));
}

const CLIENT_INFO = { name: 'cubo', title: 'Cubo', version: '0.1.0' };
const CANCELLED: acp.RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };
const DECLINED: acp.CreateElicitationResponse = { action: 'decline' };

/** A terminal call answered by the session's terminals, or refused when it has none or the call fails. */
async function onTerminal<T>(
  routing: Routing,
  sessionId: string,
  call: (terminals: AgentTerminals) => Promise<Result<T, Failure>>,
): Promise<T> {
  const terminals = routing.handlers.get(sessionId)?.terminals;
  if (!terminals) throw acp.RequestError.methodNotFound('terminal/*');
  const [value, failure] = await call(terminals);
  if (failure) throw acp.RequestError.invalidParams({ failure: failure.name });
  return value;
}

const done = (result: Result<void, Failure>): Result<Record<string, never>, Failure> => {
  const [, failure] = result;
  return failure ? Fail(failure) : Ok({});
};

export class ACPConnection {
  private exitListeners: (() => void)[] = [];
  private exited = false;
  private stopping = false;
  /** Sessions being opened on this connection, which have no handlers yet. */
  private opening = 0;

  private constructor(
    private readonly process: AgentProcess,
    private readonly agent: acp.ClientContext,
    readonly init: acp.InitializeResponse,
    private readonly routing: Routing,
  ) {
    void process.exited.then(() => {
      this.exited = true;
      for (const listener of this.exitListeners) listener();
      this.exitListeners = [];
    });
  }

  static async open(launch: LaunchCommand): Promise<Result<ACPConnection, ACPRequestFailure>> {
    const process = AgentProcess.start(launch, homedir());
    const routing: Routing = { handlers: new Map(), muted: new Set(), early: new Map(), detached: new Set() };
    const connection = acp
      .client({ name: CLIENT_INFO.name })
      .onNotification(acp.methods.client.session.update, ({ params }) =>
        route(routing, params.sessionId, params.update),
      )
      .onRequest(
        acp.methods.client.session.requestPermission,
        ({ params }) => routing.handlers.get(params.sessionId)?.onPermission?.(params) ?? CANCELLED,
      )
      // Only a session's own questions reach a person; one asked outside any session is declined.
      .onRequest(acp.methods.client.elicitation.create, ({ params }) => {
        const sessionId = 'sessionId' in params ? params.sessionId : undefined;
        const handlers = typeof sessionId === 'string' ? routing.handlers.get(sessionId) : undefined;
        return handlers?.onElicitation?.(params) ?? DECLINED;
      })
      .onRequest(acp.methods.client.terminal.create, ({ params }) =>
        onTerminal(routing, params.sessionId, async (terminals) => {
          const [terminalId, failure] = await terminals.create(terminalRunFrom(params));
          return failure ? Fail(failure) : Ok({ terminalId });
        }),
      )
      .onRequest(acp.methods.client.terminal.output, ({ params }) =>
        onTerminal(routing, params.sessionId, async (terminals) => {
          const [output, failure] = terminals.output(params.terminalId);
          return failure ? Fail(failure) : Ok(terminalOutputFrom(output));
        }),
      )
      .onRequest(acp.methods.client.terminal.waitForExit, ({ params }) =>
        onTerminal(routing, params.sessionId, (terminals) => terminals.waitForExit(params.terminalId)),
      )
      .onRequest(acp.methods.client.terminal.kill, ({ params }) =>
        onTerminal(routing, params.sessionId, async (terminals) => done(terminals.kill(params.terminalId))),
      )
      .onRequest(acp.methods.client.terminal.release, ({ params }) =>
        onTerminal(routing, params.sessionId, async (terminals) => done(terminals.release(params.terminalId))),
      )
      .connect(process.stream);
    const params: acp.InitializeRequest = {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { auth: { terminal: true }, elicitation: { form: {} }, terminal: true },
      clientInfo: CLIENT_INFO,
    };
    const initialized = connection.agent.request(acp.methods.agent.initialize, params);
    const outcome = await Promise.race([
      initialized.then(
        (init) => ({ init }),
        async (error: unknown) => ({ error: await explainFailure(error, process.exited) }),
      ),
      process.exited.then((exit) => ({ error: new Error(describeExit(exit)) })),
    ]);
    if ('error' in outcome) {
      process.stop();
      return Fail(new ACPRequestFailure(outcome.error));
    }
    return Ok(new ACPConnection(process, connection.agent, outcome.init, routing));
  }

  get alive(): boolean {
    return !this.exited && !this.stopping;
  }

  /** No session uses the connection, nor is one being opened on it. */
  get idle(): boolean {
    return this.routing.handlers.size === 0 && this.opening === 0;
  }

  /**
   * Counts a session being opened as using the connection until the returned release runs, once it attached or failed; a
   * release that runs again changes nothing.
   */
  holdForOpening(): () => void {
    this.opening += 1;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.opening -= 1;
    };
  }

  get capabilities(): acp.AgentCapabilities {
    return this.init.agentCapabilities ?? {};
  }

  onExit(listener: () => void): void {
    this.exitListeners.push(listener);
  }

  /** Routes the session's updates to `handlers`, first the ones that came before anybody listened. */
  attach(sessionId: string, handlers: SessionHandlers): void {
    this.routing.handlers.set(sessionId, handlers);
    const waiting = this.routing.early.get(sessionId) ?? [];
    this.routing.early.delete(sessionId);
    for (const update of waiting) handlers.onUpdate(update);
  }

  detach(sessionId: string): void {
    this.routing.handlers.delete(sessionId);
    this.routing.early.delete(sessionId);
    this.routing.detached.add(sessionId);
  }

  newSession(params: acp.NewSessionRequest): Call<acp.NewSessionResponse> {
    return this.call(() => this.agent.request(acp.methods.agent.session.new, params));
  }

  listSessions(params: acp.ListSessionsRequest): Call<acp.ListSessionsResponse> {
    return this.call(() => this.agent.request(acp.methods.agent.session.list, params));
  }

  resumeSession(params: acp.ResumeSessionRequest): Call<acp.ResumeSessionResponse> {
    this.routing.detached.delete(params.sessionId);
    return this.call(() => this.agent.request(acp.methods.agent.session.resume, params));
  }

  async loadSession(params: acp.LoadSessionRequest): Call<acp.LoadSessionResponse> {
    this.routing.detached.delete(params.sessionId);
    this.routing.muted.add(params.sessionId);
    const result = await this.call(() => this.agent.request(acp.methods.agent.session.load, params));
    this.routing.muted.delete(params.sessionId);
    return result;
  }

  prompt(params: acp.PromptRequest): Call<acp.PromptResponse> {
    return this.call(() => this.agent.request(acp.methods.agent.session.prompt, params));
  }

  async cancel(sessionId: string): Promise<void> {
    await this.call(() => this.agent.notify(acp.methods.agent.session.cancel, { sessionId }));
  }

  setMode(sessionId: string, modeId: string): Call<unknown> {
    return this.call(() => this.agent.request(acp.methods.agent.session.setMode, { sessionId, modeId }));
  }

  setConfigOption(sessionId: string, configId: string, value: string): Call<acp.SetSessionConfigOptionResponse> {
    return this.call(() =>
      this.agent.request(acp.methods.agent.session.setConfigOption, { sessionId, configId, value }),
    );
  }

  async closeSession(sessionId: string): Promise<void> {
    this.detach(sessionId);
    if (this.capabilities.sessionCapabilities?.close && this.alive) {
      await this.call(() => this.agent.request(acp.methods.agent.session.close, { sessionId }));
    }
  }

  authenticate(methodId: string): Call<unknown> {
    return this.call(() => this.agent.request(acp.methods.agent.authenticate, { methodId }));
  }

  authStatus(): Call<acp.AuthStatusResponse> {
    return this.call(() => this.agent.request(acp.methods.agent.auth.status, {}));
  }

  logout(): Call<unknown> {
    return this.call(() => this.agent.request(acp.methods.agent.logout, {}));
  }

  stop(): void {
    this.stopping = true;
    this.process.stop();
  }

  private async call<T>(request: () => Promise<T>): Call<T> {
    const outcome = await request().then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    return 'value' in outcome
      ? Ok(outcome.value)
      : Fail(new ACPRequestFailure(await explainFailure(outcome.error, this.process.exited)));
  }
}
