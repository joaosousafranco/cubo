import type * as acp from '@agentclientprotocol/sdk';
import type { SessionCommand } from '@cubo/contract/kernel/Compaction';
import type { HarnessSignIn } from '@cubo/contract/kernel/HarnessSignIn';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Harness, HarnessProbe } from '../../domain/models/Harness';
import { HarnessAuthenticationFailure } from '../../domain/models/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../domain/models/HarnessUnavailableFailure';
import { ToollessRefusedFailure } from '../../domain/models/ToollessRefusedFailure';
import type {
  AgentRuntime,
  AgentSession,
  ConnectionFailure,
  ListedSession,
  SessionListing,
  SessionRequest,
} from '../../domain/ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScratchSpace } from '../../domain/ports/ScratchSpace';

import type { ACPConnection } from '../acp-connection/ACPConnection';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPConnector } from '../acp-connector/ACPConnector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPErrors } from '../acp-errors/ACPErrors';
import type { ACPRequestFailure } from '../acp-request-failure/ACPRequestFailure';
import { ACPToolCalls } from '../acp-tool-calls/ACPToolCalls';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPToolServers } from '../acp-tool-servers/ACPToolServers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPTranslation } from '../acp-translation/ACPTranslation';
import { AgentProcess, type LaunchCommand } from '../agent-process/AgentProcess';
import { ACPAgentSession } from './ACPAgentSession';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LaunchResolver } from './LaunchResolver';

/** What a check finds, before the office dates it. */
type Probed = Omit<HarnessProbe, 'probedAt'>;

type Opened = {
  readonly sessionId: string;
  readonly response: acp.NewSessionResponse | acp.ResumeSessionResponse | acp.LoadSessionResponse;
  readonly resumed: boolean;
};

/** Starts the instructions a resumed session on a harness without system prompts is given again, in its next prompt. */
export const REPLACED_INSTRUCTIONS_HEADER =
  'Your instructions changed. The instructions below replace the ones you were given earlier in this session; follow these from now on.';

const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * How long a harness has to answer a check, from starting its agent to the last answer. An agent started through a package
 * runner downloads itself the first time, which can take minutes on a slow line; and a browser gives up on a request
 * with no answer after about five.
 */
export const CHECK_TIMEOUT_MS = 3 * 60 * 1000;

/** How long a check waits for the sign-in status of an agent that already opened a session. */
export const STATUS_TIMEOUT_MS = 10_000;

const CHECK_TOO_LONG = `Its agent did not answer within ${CHECK_TIMEOUT_MS / 60_000} minutes. Check that it starts in a terminal, then check it again.`;
const LOGIN_TOO_LONG = 'The sign-in was not finished in time.';
const CLOSING = 'The office is shutting down.';

/** How many pages of sessions the office reads from a harness. */
const MAX_LIST_PAGES = 5;

/** How long a probe waits for the commands a new session offers; an agent that offers none costs this much. */
const COMMANDS_WAIT_MS = 500;

/**
 * What the bundled Claude Code adapter reads from a new session to leave the folder's own settings unread: its settings
 * files, their sign-in command, hooks and environment values, its MCP servers and its CLAUDE.md. The person's settings
 * and the computer's managed settings still apply.
 */
const OWN_SETTINGS_OPTIONS = { settingSources: ['user'] };

/** What it reads for a harness check: the person's own settings alone, and no record of the session in their history. */
const CHECK_OPTIONS = { ...OWN_SETTINGS_OPTIONS, persistSession: false };

/**
 * What OpenCode reads in its environment to leave projects' settings unread; nothing else the office supports reads it.
 * Every harness with a command of its own is given it, as OpenCode can be behind any command, and only for checks and
 * sign-ins: a task reads its project's settings.
 */
const OPENCODE_CHECK_ENV = { OPENCODE_DISABLE_PROJECT_CONFIG: '1' };

/** The kind of scratch folder a harness check or a terminal sign-in runs in. */
const SCRATCH_KIND = 'harness';

/** What it reads to open a session without tools, kept out of the person's history. */
const TOOLLESS_OPTIONS = {
  tools: [],
  strictMcpConfig: true,
  settings: { disableAllHooks: true },
  persistSession: false,
};

/** Agents of any ACP harness: a process per harness, shared by its sessions, and one of their own for the rest. */
@Injectable()
export class ACPAgentRuntime implements AgentRuntime {
  /** How long a terminal sign-in may take before it is given up. */
  protected readonly loginTimeoutMs: number = LOGIN_TIMEOUT_MS;
  private readonly pool = new Map<string, Promise<Result<ACPConnection, ConnectionFailure>>>();
  /** The checks and terminal sign-ins under way, each with what stops it. */
  private readonly running = new Map<AbortController, Promise<unknown>>();
  private closing = false;

  constructor(
    private readonly connector: ACPConnector,
    private readonly launches: LaunchResolver,
    private readonly toolServers: ACPToolServers,
    private readonly translation: ACPTranslation,
    private readonly errors: ACPErrors,
    private readonly scratch: ScratchSpace,
  ) {}

  async openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>> {
    const { harness, listener } = request;
    const [connection, connectionFailure] = await this.pooled(harness);
    if (connectionFailure) return Fail(connectionFailure);
    const systemPrompt = connection.capabilities.sessionCapabilities?.systemPrompt
      ? { mode: 'append', content: [{ type: 'text' as const, text: request.instructions }] }
      : undefined;
    const mcpServers = [
      ...this.toolServers.serversFor(request.tools, connection.capabilities),
      ...(request.servers ?? []).map((server) => this.toolServers.stdioServer(server)),
    ];
    const base = {
      cwd: request.cwd,
      mcpServers,
      ...(systemPrompt ? { systemPrompt } : {}),
      ...this.limitsOf(request),
    };
    // Another session closing while this one opens leaves the process running for it.
    const release = connection.holdForOpening();
    const [opened, failure] = await this.resumeOrCreate(connection, base, request.resumeSessionId);
    if (failure) {
      release();
      this.releaseIfIdle(connection);
      // Only a session asked to be without tools can be refused for that.
      return Fail(
        request.toolless && base._meta && this.errors.isToollessRefusal(failure.error)
          ? new ToollessRefusedFailure(harness.id)
          : this.connectionFailure(harness, failure),
      );
    }
    const toolCalls = new ACPToolCalls();
    connection.attach(opened.sessionId, {
      onUpdate: (update) => {
        toolCalls.note(update);
        // A subagent's work comes under its own session id: the announcement is what ties it to this one.
        if (update.sessionUpdate === 'subagent_update') listener.onReach();
        for (const activity of this.translation.activitiesFromUpdate(update))
          listener.onActivity(activity);
      },
      onPermission: async (params) => {
        const completed = toolCalls.completed(params.toolCall);
        const { toolCall, tooLong } = completed;
        const input = this.translation.reviewInputFrom({ ...params, toolCall });
        return this.translation.permissionResponseFrom(
          await listener.onPermission(
            this.translation.permissionRequestFrom(params, completed),
            tooLong ? { ...input, tooLong } : input,
          ),
          params.options,
        );
      },
      onElicitation: async (params) => {
        const question = this.translation.elicitedQuestionFrom(params);
        if (question) return question.answer(await listener.onPermission(question.request));
        listener.onReach();
        return { action: 'decline' };
      },
      onRefused: () => listener.onReach(),
      ...(request.terminals ? { terminals: request.terminals } : {}),
    });
    release();
    const session = new ACPAgentSession(
      connection,
      {
        id: opened.sessionId,
        harnessId: harness.id,
        controls: this.translation.controlsFrom(
          opened.response.modes,
          opened.response.configOptions,
        ),
        targets: this.translation.controlTargets(opened.response.configOptions),
        resumed: opened.resumed,
        acceptsImages: Boolean(connection.capabilities.promptCapabilities?.image),
        ...this.preambleFor(request, Boolean(systemPrompt), opened.resumed),
      },
      () => this.releaseIfIdle(connection),
      this.errors,
      this.translation,
      () => toolCalls.clear(),
    );
    return Ok(session);
  }

  probe(harness: Harness): Promise<Result<Probed, ConnectionFailure>> {
    return this.inPrivateFolder(harness, async (folder, stop) => {
      const stopped = (): Result<Probed, ConnectionFailure> =>
        Fail(new HarnessUnavailableFailure(harness.id, String(stop.signal.reason)));
      // The office can shut down while the folder is made: no agent is started then.
      if (stop.signal.aborted) return stopped();
      const limit = setTimeout(() => stop.abort(CHECK_TOO_LONG), CHECK_TIMEOUT_MS);
      const [connection, failure] = await this.connect(
        harness,
        this.checkLaunch(harness),
        stop.signal,
      );
      const checked = failure
        ? Fail<Probed, ConnectionFailure>(failure)
        : await this.unlessStopped(stop.signal, this.check(harness, connection, folder));
      // The limit is on the answers: an agent that gave them and is slow to exit answered in time.
      clearTimeout(limit);
      const result = checked && !stop.signal.aborted ? checked : stopped();
      await connection?.end();
      return result;
    });
  }

  async authenticate(harness: Harness, methodId: string): Promise<Result<void, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness, this.checkLaunch(harness));
    if (failure) return Fail(failure);
    const method = connection.init.authMethods?.find((m) => m.id === methodId);
    if (!method || !('type' in method) || method.type !== 'terminal') {
      const [, authFailure] = await connection.authenticate(methodId);
      connection.stop();
      return authFailure
        ? Fail(
            new HarnessAuthenticationFailure(harness.id, this.errors.messageOf(authFailure.error)),
          )
        : Ok(undefined);
    }
    connection.stop();
    return this.runTerminalLogin(harness, method);
  }

  async signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness, this.checkLaunch(harness));
    if (failure) return Fail(failure);
    const auth = connection.capabilities.auth;
    const [status] = auth?.status ? await connection.authStatus() : [undefined];
    connection.stop();
    return Ok(this.translation.signInFrom(status, Boolean(auth?.logout)));
  }

  async signOut(harness: Harness): Promise<Result<void, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness, this.checkLaunch(harness));
    if (failure) return Fail(failure);
    if (!connection.capabilities.auth?.logout) {
      connection.stop();
      return Fail(
        new HarnessAuthenticationFailure(harness.id, 'Its agent cannot sign out from the office.'),
      );
    }
    const [, logoutFailure] = await connection.logout();
    connection.stop();
    return logoutFailure
      ? Fail(
          new HarnessAuthenticationFailure(harness.id, this.errors.messageOf(logoutFailure.error)),
        )
      : Ok(undefined);
  }

  /** Asks the harness, on a connection of its own, for the sessions it keeps for the folder, a few pages at most. */
  async listSessions(
    harness: Harness,
    cwd: string,
  ): Promise<Result<SessionListing, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    const { sessionCapabilities, loadSession } = connection.capabilities;
    const resumable = Boolean(sessionCapabilities?.resume || loadSession);
    const sessions: ListedSession[] = [];
    let cursor: string | undefined;
    for (let page = 0; sessionCapabilities?.list && page < MAX_LIST_PAGES; page += 1) {
      const [listed] = await connection.listSessions({ cwd, ...(cursor ? { cursor } : {}) });
      if (!listed) break;
      sessions.push(
        ...listed.sessions
          .filter((each) => each.cwd === cwd)
          .map((each) => this.listedSession(each)),
      );
      cursor = listed.nextCursor ?? undefined;
      if (!cursor) break;
    }
    connection.stop();
    return Ok({ sessions, resumable });
  }

  async stopChecks(): Promise<void> {
    this.closing = true;
    for (const stop of this.running.keys()) stop.abort(CLOSING);
    await Promise.allSettled(this.running.values());
  }

  async shutdown(): Promise<void> {
    await this.stopChecks();
    const connections = await Promise.all(this.pool.values());
    this.pool.clear();
    for (const [connection] of connections) connection?.stop();
  }

  private pooled(harness: Harness): Promise<Result<ACPConnection, ConnectionFailure>> {
    const key = this.poolKey(harness);
    const existing = this.pool.get(key);
    if (!existing) return this.openPooled(key, harness);
    return existing.then((result) => (result[0]?.alive ? result : this.openPooled(key, harness)));
  }

  private openPooled(
    key: string,
    harness: Harness,
  ): Promise<Result<ACPConnection, ConnectionFailure>> {
    const opening = this.connect(harness).then((result) => {
      const [connection] = result;
      if (connection)
        connection.onExit(() => this.pool.get(key) === opening && this.pool.delete(key));
      else this.pool.delete(key);
      return result;
    });
    this.pool.set(key, opening);
    return opening;
  }

  /** Asks an agent what it offers, in a session of its own that is closed again. */
  private async check(
    harness: Harness,
    connection: ACPConnection,
    folder: string,
  ): Promise<Result<Probed, ConnectionFailure>> {
    const [session, sessionFailure] = await connection.newSession({
      cwd: folder,
      mcpServers: [],
      ...this.adapterOptions(harness, CHECK_OPTIONS),
    });
    if (sessionFailure && !this.errors.isAuthRequired(sessionFailure.error)) {
      return Fail(this.connectionFailure(harness, sessionFailure));
    }
    const commands = session ? await this.offeredCommands(connection, session.sessionId) : [];
    const needsSignIn = session ? await this.saysSignedOut(connection) : true;
    if (session) await connection.closeSession(session.sessionId);
    return Ok(this.translation.probeFrom(connection.init, session, needsSignIn, commands));
  }

  /**
   * Whether an agent that opened a session says that nobody is signed in. Only one that advertises a status is asked,
   * and no answer in time or an unknown one says nothing.
   */
  private async saysSignedOut(connection: ACPConnection): Promise<boolean> {
    if (!connection.capabilities.auth?.status) return false;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), STATUS_TIMEOUT_MS);
    const answered = await this.unlessStopped(stop.signal, connection.authStatus());
    clearTimeout(limit);
    const status = answered?.[0];
    return this.translation.signInFrom(status, false).state === 'signedOut';
  }

  /** What `work` gives, or nothing as soon as the signal aborts. */
  private unlessStopped<T>(signal: AbortSignal, work: Promise<T>): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const stopped = (): void => resolve(undefined);
      if (signal.aborted) stopped();
      else signal.addEventListener('abort', stopped, { once: true });
      work.then(resolve, reject);
    });
  }

  /** How a check or a sign-in starts the harness's agent. */
  private checkLaunch(harness: Harness): LaunchCommand {
    const launch = this.launches.resolve(harness);
    return harness.launch.kind === 'command'
      ? { ...launch, env: { ...launch.env, ...OPENCODE_CHECK_ENV } }
      : launch;
  }

  private async connect(
    harness: Harness,
    launch: LaunchCommand = this.launches.resolve(harness),
    signal?: AbortSignal,
  ): Promise<Result<ACPConnection, ConnectionFailure>> {
    const [connection, failure] = await this.connector.open(launch, signal);
    return failure
      ? Fail(new HarnessUnavailableFailure(harness.id, this.errors.messageOf(failure.error)))
      : Ok(connection);
  }

  private async resumeOrCreate(
    connection: ACPConnection,
    base: acp.NewSessionRequest,
    resumeSessionId: string | undefined,
  ): Promise<Result<Opened, ACPRequestFailure>> {
    const capabilities = connection.capabilities;
    if (resumeSessionId && (capabilities.sessionCapabilities?.resume || capabilities.loadSession)) {
      const params = { ...base, sessionId: resumeSessionId };
      const [response, failure] = capabilities.sessionCapabilities?.resume
        ? await connection.resumeSession(params)
        : await connection.loadSession(params);
      if (failure && this.errors.isAuthRequired(failure.error)) return Fail(failure);
      if (response) return Ok({ sessionId: resumeSessionId, response, resumed: true });
    }
    const [response, failure] = await connection.newSession(base);
    return failure
      ? Fail(failure)
      : Ok({ sessionId: response.sessionId, response, resumed: false });
  }

  /** How a session's limits are asked for. */
  private limitsOf({
    harness,
    toolless,
    ownSettingsOnly,
  }: SessionRequest): Pick<acp.NewSessionRequest, '_meta'> {
    if (!(toolless || ownSettingsOnly)) return {};
    return this.adapterOptions(harness, {
      ...OWN_SETTINGS_OPTIONS,
      ...(toolless ? TOOLLESS_OPTIONS : {}),
    });
  }

  /** The options of a new session: only the bundled adapter reads any. */
  private adapterOptions(harness: Harness, options: object): Pick<acp.NewSessionRequest, '_meta'> {
    const bundled =
      harness.launch.kind === 'bundled' && harness.launch.entry === 'claude-agent-acp';
    return bundled ? { _meta: { claudeCode: { options } } } : {};
  }

  /**
   * Runs `work` in a new, empty scratch folder under the office's data folder, and removes it. A harness reads settings
   * from the folder it starts in and from folders above it, so none of them is one other users share. `work` is given
   * what stops it, which a shutting down office does.
   */
  private async inPrivateFolder<T>(
    harness: Harness,
    work: (folder: string, stop: AbortController) => Promise<Result<T, ConnectionFailure>>,
  ): Promise<Result<T, ConnectionFailure>> {
    if (this.closing) return Fail(new HarnessUnavailableFailure(harness.id, CLOSING));
    const stop = new AbortController();
    // Started a tick later, so that it can be stopped from its very first step.
    const running = Promise.resolve().then(() =>
      this.inNewFolder(harness, (folder) => work(folder, stop)),
    );
    this.running.set(stop, running);
    try {
      return await running;
    } finally {
      this.running.delete(stop);
    }
  }

  private async inNewFolder<T>(
    harness: Harness,
    work: (folder: string) => Promise<Result<T, ConnectionFailure>>,
  ): Promise<Result<T, ConnectionFailure>> {
    let folder: string;
    try {
      folder = await this.scratch.create(SCRATCH_KIND);
    } catch (error) {
      return Fail(
        new HarnessUnavailableFailure(
          harness.id,
          `No private folder could be made to run it in: ${String(error)}`,
        ),
      );
    }
    try {
      return await work(folder);
    } finally {
      await this.scratch.remove(folder);
    }
  }

  /** What a harness without system prompts is told before its next prompt: the instructions of a new session, or the changed ones of a resumed one. */
  private preambleFor(
    request: SessionRequest,
    takesSystemPrompt: boolean,
    resumed: boolean,
  ): { readonly preamble?: string } {
    if (takesSystemPrompt) return {};
    if (!resumed) return { preamble: request.instructions };
    return request.instructionsChanged
      ? { preamble: `${REPLACED_INSTRUCTIONS_HEADER}\n\n${request.instructions}` }
      : {};
  }

  private connectionFailure(harness: Harness, failure: ACPRequestFailure): ConnectionFailure {
    const message = this.errors.messageOf(failure.error);
    return this.errors.isAuthRequired(failure.error)
      ? new HarnessAuthenticationFailure(harness.id, message)
      : new HarnessUnavailableFailure(harness.id, message);
  }

  private releaseIfIdle(connection: ACPConnection): void {
    if (connection.idle) connection.stop();
  }

  private async runTerminalLogin(
    harness: Harness,
    method: acp.AuthMethodTerminal,
  ): Promise<Result<void, ConnectionFailure>> {
    const launch = this.checkLaunch(harness);
    return this.inPrivateFolder(harness, async (folder, stop) => {
      const login = AgentProcess.start(
        {
          command: launch.command,
          args: [...launch.args, ...(method.args ?? [])],
          env: { ...launch.env, ...method.env },
        },
        folder,
      );
      const limit = setTimeout(() => stop.abort(LOGIN_TOO_LONG), this.loginTimeoutMs);
      const exit = await this.unlessStopped(stop.signal, login.exited);
      clearTimeout(limit);
      if (!exit) {
        await login.end();
        return Fail(new HarnessAuthenticationFailure(harness.id, String(stop.signal.reason)));
      }
      return exit.code === 0
        ? Ok(undefined)
        : Fail(new HarnessAuthenticationFailure(harness.id, this.errors.describeExit(exit)));
    });
  }

  private poolKey(harness: Harness): string {
    return `${harness.id}:${JSON.stringify(this.launches.resolve(harness))}`;
  }

  private listedSession(info: acp.SessionInfo): ListedSession {
    return {
      sessionId: info.sessionId,
      ...(info.title ? { title: info.title } : {}),
      ...(info.updatedAt ? { updatedAt: info.updatedAt } : {}),
    };
  }

  /** The slash commands an agent offers in a new session, as its first update about them says. */
  private offeredCommands(
    connection: ACPConnection,
    sessionId: string,
  ): Promise<readonly SessionCommand[]> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve([]), COMMANDS_WAIT_MS);
      connection.attach(sessionId, {
        onUpdate: (update) => {
          const [first] = this.translation.activitiesFromUpdate(update);
          if (first?.type !== 'commands') return;
          clearTimeout(timer);
          resolve(first.commands);
        },
      });
    });
  }
}
