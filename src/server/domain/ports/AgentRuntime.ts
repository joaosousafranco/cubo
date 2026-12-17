import type { Failure, Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentActivity, SessionControls } from '#shared/kernel/AgentActivity';
import type { HarnessSignIn } from '#shared/kernel/HarnessSignIn';
import type { TurnTokens } from '#shared/kernel/Tokens';

import type { AgentRequestFailure } from '../models/harness/failures/AgentRequestFailure';
import type { AgentTurnFailure } from '../models/harness/failures/AgentTurnFailure';
import type { HarnessAuthenticationFailure } from '../models/harness/failures/HarnessAuthenticationFailure';
import type { HarnessUnavailableFailure } from '../models/harness/failures/HarnessUnavailableFailure';
import type { Harness, HarnessProbe } from '../models/harness/Harness';
import type { PermissionDecision } from '../models/task/PermissionPolicy';
import type { PermissionRequest } from '../models/task/Task';
import type { StdioToolServer, ToolEndpoint } from './ToolAccess';

export type PromptContent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly mimeType: string; readonly data: string };

export type TurnEnd = {
  readonly stopReason: 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled';
  /** What the turn cost, when its agent says. */
  readonly tokens?: TurnTokens;
};

/** Why a turn did not end: the agent failed it, or its sign-in ran out and it asks for one again. */
export type TurnFailure = AgentTurnFailure | HarnessAuthenticationFailure;

export type AgentSessionListener = {
  onActivity(activity: AgentActivity): void;
  onPermission(request: Omit<PermissionRequest, 'requestedAt'>): Promise<PermissionDecision>;
};

export type AgentSession = {
  readonly id: string;
  readonly controls: SessionControls;
  readonly resumed: boolean;
  /** The agent takes images in a prompt; otherwise they go to the task's folder like other files. */
  readonly acceptsImages: boolean;
  prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, TurnFailure>>;
  cancel(): Promise<void>;
  setMode(modeId: string): Promise<Result<void, AgentRequestFailure>>;
  setModel(modelId: string): Promise<Result<void, AgentRequestFailure>>;
  /** How hard the agent thinks: one of the efforts its controls offer for the current model. */
  setEffort(effortId: string): Promise<Result<void, AgentRequestFailure>>;
  close(): Promise<void>;
};

export type SessionRequest = {
  readonly harness: Harness;
  readonly cwd: string;
  readonly instructions: string;
  readonly listener: AgentSessionListener;
  readonly resumeSessionId?: string;
  /** The office's own tools, for this session's agent. */
  readonly tools?: ToolEndpoint;
  /** More MCP servers the agent starts itself, such as its test browser. */
  readonly servers?: readonly StdioToolServer[];
  /** Where the agent's commands run when it asks the office for a terminal; without it, the office has none to give. */
  readonly terminals?: AgentTerminals;
};

/** A command an agent asks the office to run in a terminal. */
export type AgentTerminalRun = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** The most of the output to keep, in bytes; the newest part is kept. */
  readonly outputByteLimit?: number;
};

/** What a terminal printed so far, and how it ended when it has. */
export type AgentTerminalOutput = {
  readonly output: string;
  readonly truncated: boolean;
  readonly exited: boolean;
  readonly exitCode?: number;
};

/** The terminals an agent opens through the protocol: each is a tab on the floor, opened by the agent. */
export type AgentTerminals = {
  create(run: AgentTerminalRun): Promise<Result<string, Failure>>;
  output(terminalId: string): Result<AgentTerminalOutput, Failure>;
  waitForExit(terminalId: string): Promise<Result<{ readonly exitCode?: number }, Failure>>;
  kill(terminalId: string): Result<void, Failure>;
  /** The agent is done with it: what still runs is stopped; the tab stays for the user to read and close. */
  release(terminalId: string): Result<void, Failure>;
};

export type ConnectionFailure = HarnessUnavailableFailure | HarnessAuthenticationFailure;

/** A session a harness keeps, started anywhere: its id, and what the harness says of it. */
export type ListedSession = {
  readonly sessionId: string;
  readonly title?: string;
  readonly updatedAt?: string;
};

/** The sessions a harness keeps for a folder, and whether it can pick one of them up again. */
export type SessionListing = { readonly sessions: readonly ListedSession[]; readonly resumable: boolean };

export type AgentRuntime = {
  openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>>;
  probe(harness: Harness): Promise<Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure>>;
  authenticate(harness: Harness, methodId: string): Promise<Result<void, ConnectionFailure>>;
  /** Who the harness is signed in as; `unknown` when its agent does not say. */
  signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>>;
  /** Signs the harness out, when its agent can. */
  signOut(harness: Harness): Promise<Result<void, ConnectionFailure>>;
  /** The sessions the harness keeps for a folder; none when it cannot list them. */
  listSessions(harness: Harness, cwd: string): Promise<Result<SessionListing, ConnectionFailure>>;
  shutdown(): Promise<void>;
};
