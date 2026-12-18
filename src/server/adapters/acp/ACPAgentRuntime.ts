import { tmpdir } from 'node:os';

import type * as acp from '@agentclientprotocol/sdk';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { SessionCommand } from '#shared/kernel/Compaction';
import type { HarnessSignIn } from '#shared/kernel/HarnessSignIn';
import { HarnessAuthenticationFailure } from '../../domain/models/harness/failures/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../domain/models/harness/failures/HarnessUnavailableFailure';
import type { Harness, HarnessProbe } from '../../domain/models/harness/Harness';
import type {
  AgentRuntime,
  AgentSession,
  ConnectionFailure,
  ListedSession,
  SessionListing,
  SessionRequest,
} from '../../domain/ports/AgentRuntime';
import { ACPAgentSession } from './ACPAgentSession';
import { ACPConnection } from './ACPConnection';
import { isAuthRequired, messageOf } from './ACPErrors';
import type { ACPRequestFailure } from './ACPRequestFailure';
import { stdioServer, type ToolShim, toolServersFor } from './ACPToolServers';
import {
  activitiesFromUpdate,
  controlsFrom,
  controlTargets,
  elicitedQuestionFrom,
  permissionRequestFrom,
  permissionResponseFrom,
  probeFrom,
  signInFrom,
} from './ACPTranslation';
import { AgentProcess, describeExit } from './AgentProcess';
import { resolveLaunch } from './LaunchResolver';

type Opened = {
  readonly sessionId: string;
  readonly response: acp.NewSessionResponse | acp.ResumeSessionResponse | acp.LoadSessionResponse;
  readonly resumed: boolean;
};

export type ACPRuntimeOptions = {
  readonly loginTimeoutMs?: number;
  /** How agents that cannot reach an HTTP MCP server reach the office's tools. */
  readonly toolShim?: ToolShim;
};

const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

export class ACPAgentRuntime implements AgentRuntime {
  private readonly pool = new Map<string, Promise<Result<ACPConnection, ConnectionFailure>>>();

  constructor(private readonly options: ACPRuntimeOptions = {}) {}

  async openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>> {
    const { harness, listener } = request;
    const [connection, connectionFailure] = await this.pooled(harness);
    if (connectionFailure) return Fail(connectionFailure);
    const systemPrompt = connection.capabilities.sessionCapabilities?.systemPrompt
      ? { mode: 'append', content: [{ type: 'text' as const, text: request.instructions }] }
      : undefined;
    const mcpServers = [
      ...toolServersFor(request.tools, connection.capabilities, this.options.toolShim),
      ...(request.servers ?? []).map(stdioServer),
    ];
    const base = { cwd: request.cwd, mcpServers, ...(systemPrompt ? { systemPrompt } : {}) };
    // Another session closing while this one opens leaves the process running for it.
    const release = connection.holdForOpening();
    const [opened, failure] = await this.resumeOrCreate(connection, base, request.resumeSessionId);
    if (failure) {
      release();
      this.releaseIfIdle(connection);
      return Fail(this.connectionFailure(harness, failure));
    }
    connection.attach(opened.sessionId, {
      onUpdate: (update) => {
        for (const activity of activitiesFromUpdate(update)) listener.onActivity(activity);
      },
      onPermission: async (params) =>
        permissionResponseFrom(await listener.onPermission(permissionRequestFrom(params))),
      onElicitation: async (params) => {
        const question = elicitedQuestionFrom(params);
        return question ? question.answer(await listener.onPermission(question.request)) : { action: 'decline' };
      },
      ...(request.terminals ? { terminals: request.terminals } : {}),
    });
    release();
    const session = new ACPAgentSession(
      connection,
      {
        id: opened.sessionId,
        harnessId: harness.id,
        controls: controlsFrom(opened.response.modes, opened.response.configOptions),
        targets: controlTargets(opened.response.configOptions),
        resumed: opened.resumed,
        acceptsImages: Boolean(connection.capabilities.promptCapabilities?.image),
        ...(systemPrompt || opened.resumed ? {} : { preamble: request.instructions }),
      },
      () => this.releaseIfIdle(connection),
    );
    return Ok(session);
  }

  async probe(harness: Harness): Promise<Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    const [session, sessionFailure] = await connection.newSession({ cwd: tmpdir(), mcpServers: [] });
    const commands = session ? await offeredCommands(connection, session.sessionId) : [];
    if (session) await connection.closeSession(session.sessionId);
    connection.stop();
    if (sessionFailure && !isAuthRequired(sessionFailure.error)) {
      return Fail(this.connectionFailure(harness, sessionFailure));
    }
    return Ok(probeFrom(connection.init, session, Boolean(sessionFailure), commands));
  }

  async authenticate(harness: Harness, methodId: string): Promise<Result<void, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    const method = connection.init.authMethods?.find((m) => m.id === methodId);
    if (!method || !('type' in method) || method.type !== 'terminal') {
      const [, authFailure] = await connection.authenticate(methodId);
      connection.stop();
      return authFailure
        ? Fail(new HarnessAuthenticationFailure(harness.id, messageOf(authFailure.error)))
        : Ok(undefined);
    }
    connection.stop();
    return this.runTerminalLogin(harness, method);
  }

  async signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    const auth = connection.capabilities.auth;
    const [status] = auth?.status ? await connection.authStatus() : [undefined];
    connection.stop();
    return Ok(signInFrom(status, Boolean(auth?.logout)));
  }

  async signOut(harness: Harness): Promise<Result<void, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    if (!connection.capabilities.auth?.logout) {
      connection.stop();
      return Fail(new HarnessAuthenticationFailure(harness.id, 'Its agent cannot sign out from the office.'));
    }
    const [, logoutFailure] = await connection.logout();
    connection.stop();
    return logoutFailure
      ? Fail(new HarnessAuthenticationFailure(harness.id, messageOf(logoutFailure.error)))
      : Ok(undefined);
  }

  /** Asks the harness, on a connection of its own, for the sessions it keeps for the folder, a few pages at most. */
  async listSessions(harness: Harness, cwd: string): Promise<Result<SessionListing, ConnectionFailure>> {
    const [connection, failure] = await this.connect(harness);
    if (failure) return Fail(failure);
    const { sessionCapabilities, loadSession } = connection.capabilities;
    const resumable = Boolean(sessionCapabilities?.resume || loadSession);
    const sessions: ListedSession[] = [];
    let cursor: string | undefined;
    for (let page = 0; sessionCapabilities?.list && page < MAX_LIST_PAGES; page += 1) {
      const [listed] = await connection.listSessions({ cwd, ...(cursor ? { cursor } : {}) });
      if (!listed) break;
      sessions.push(...listed.sessions.filter((each) => each.cwd === cwd).map(listedSession));
      cursor = listed.nextCursor ?? undefined;
      if (!cursor) break;
    }
    connection.stop();
    return Ok({ sessions, resumable });
  }

  async shutdown(): Promise<void> {
    const connections = await Promise.all(this.pool.values());
    this.pool.clear();
    for (const [connection] of connections) connection?.stop();
  }

  private pooled(harness: Harness): Promise<Result<ACPConnection, ConnectionFailure>> {
    const key = poolKey(harness);
    const existing = this.pool.get(key);
    if (!existing) return this.openPooled(key, harness);
    return existing.then((result) => (result[0]?.alive ? result : this.openPooled(key, harness)));
  }

  private openPooled(key: string, harness: Harness): Promise<Result<ACPConnection, ConnectionFailure>> {
    const opening = this.connect(harness).then((result) => {
      const [connection] = result;
      if (connection) connection.onExit(() => this.pool.get(key) === opening && this.pool.delete(key));
      else this.pool.delete(key);
      return result;
    });
    this.pool.set(key, opening);
    return opening;
  }

  private async connect(harness: Harness): Promise<Result<ACPConnection, ConnectionFailure>> {
    const [connection, failure] = await ACPConnection.open(resolveLaunch(harness));
    return failure ? Fail(new HarnessUnavailableFailure(harness.id, messageOf(failure.error))) : Ok(connection);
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
      if (failure && isAuthRequired(failure.error)) return Fail(failure);
      if (response) return Ok({ sessionId: resumeSessionId, response, resumed: true });
    }
    const [response, failure] = await connection.newSession(base);
    return failure ? Fail(failure) : Ok({ sessionId: response.sessionId, response, resumed: false });
  }

  private connectionFailure(harness: Harness, failure: ACPRequestFailure): ConnectionFailure {
    const message = messageOf(failure.error);
    return isAuthRequired(failure.error)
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
    const launch = resolveLaunch(harness);
    const login = AgentProcess.start(
      {
        command: launch.command,
        args: [...launch.args, ...(method.args ?? [])],
        env: { ...launch.env, ...method.env },
      },
      tmpdir(),
    );
    const timeout = setTimeout(() => login.stop(), this.options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS);
    const exit = await login.exited;
    clearTimeout(timeout);
    return exit.code === 0 ? Ok(undefined) : Fail(new HarnessAuthenticationFailure(harness.id, describeExit(exit)));
  }
}

function poolKey(harness: Harness): string {
  return `${harness.id}:${JSON.stringify(resolveLaunch(harness))}`;
}

/** How many pages of sessions the office reads from a harness. */
const MAX_LIST_PAGES = 5;

function listedSession(info: acp.SessionInfo): ListedSession {
  return {
    sessionId: info.sessionId,
    ...(info.title ? { title: info.title } : {}),
    ...(info.updatedAt ? { updatedAt: info.updatedAt } : {}),
  };
}

/** How long a probe waits for the commands a new session offers; an agent that offers none costs this much. */
const COMMANDS_WAIT_MS = 500;

/** The slash commands an agent offers in a new session, as its first update about them says. */
function offeredCommands(connection: ACPConnection, sessionId: string): Promise<readonly SessionCommand[]> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), COMMANDS_WAIT_MS);
    connection.attach(sessionId, {
      onUpdate: (update) => {
        const [first] = activitiesFromUpdate(update);
        if (first?.type !== 'commands') return;
        clearTimeout(timer);
        resolve(first.commands);
      },
    });
  });
}
