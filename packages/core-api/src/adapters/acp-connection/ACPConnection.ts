import * as acp from '@agentclientprotocol/sdk';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { ACPErrors } from '../acp-errors/ACPErrors';
import { ACPRequestFailure } from '../acp-request-failure/ACPRequestFailure';
import type { ACPSessionRouting, SessionHandlers } from '../acp-session-routing/ACPSessionRouting';
import type { AgentProcess } from '../agent-process/AgentProcess';

type Call<T> = Promise<Result<T, ACPRequestFailure>>;

/** One agent process, spoken to over the Agent Client Protocol, with the sessions the office opened on it. */
export class ACPConnection {
  private exitListeners: (() => void)[] = [];
  private exited = false;
  private stopping = false;
  /** Sessions being opened on this connection, which have no handlers yet. */
  private opening = 0;

  constructor(
    private readonly process: AgentProcess,
    private readonly agent: acp.ClientContext,
    readonly init: acp.InitializeResponse,
    private readonly routing: ACPSessionRouting,
    private readonly errors: ACPErrors,
  ) {
    void process.exited.then(() => {
      this.exited = true;
      for (const listener of this.exitListeners) listener();
      this.exitListeners = [];
    });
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
    const result = await this.call(() =>
      this.agent.request(acp.methods.agent.session.load, params),
    );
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
    return this.call(() =>
      this.agent.request(acp.methods.agent.session.setMode, { sessionId, modeId }),
    );
  }

  setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Call<acp.SetSessionConfigOptionResponse> {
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

  /** Stops the agent and waits until its process is gone. */
  end(): Promise<void> {
    this.stopping = true;
    return this.process.end();
  }

  private async call<T>(request: () => Promise<T>): Call<T> {
    const outcome = await request().then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    return 'value' in outcome
      ? Ok(outcome.value)
      : Fail(
          new ACPRequestFailure(
            await this.errors.explainFailure(outcome.error, this.process.exited),
          ),
        );
  }
}
