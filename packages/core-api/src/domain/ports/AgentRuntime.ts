import type { AgentActivity, SessionControls } from '@cubo/contract/kernel/AgentActivity';
import type { HarnessSignIn } from '@cubo/contract/kernel/HarnessSignIn';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import type { Failure, Result } from '@jsfsi-core/ts-crossplatform';
import type { AgentRequestFailure } from '../models/AgentRequestFailure';
import type { AgentTurnFailure } from '../models/AgentTurnFailure';
import type { Harness, HarnessProbe } from '../models/Harness';
import type { HarnessAuthenticationFailure } from '../models/HarnessAuthenticationFailure';
import type { HarnessUnavailableFailure } from '../models/HarnessUnavailableFailure';
import type { PermissionDecision } from '../models/PermissionPolicy';
import type { ReviewInput } from '../models/ReviewInput';
import type { AgentPermissionRequest, CommandWords } from '../models/Task';
import type { StdioToolServer, ToolEndpoint } from './ToolAccess';

export type PromptContent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly mimeType: string; readonly data: string };

export type TurnEnd = {
  readonly stopReason: 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled';
  /** What the turn cost, when its agent says. */
  readonly tokens?: TurnTokens;
  /** Set when the turn was cancelled before the prompt reached the agent, which therefore knows nothing of it. */
  readonly unsent?: true;
};

/** Why a turn did not end: the agent failed it, or its sign-in ran out and it asks for one again. */
export type TurnFailure = AgentTurnFailure | HarnessAuthenticationFailure;

export type AgentSessionListener = {
  onActivity(activity: AgentActivity): void;
  /** `reviewInput` is the request's full text, for the rule reviewer alone. */
  onPermission(
    request: AgentPermissionRequest,
    reviewInput?: ReviewInput,
  ): Promise<PermissionDecision>;
  /**
   * The agent reached for a tool in a way no activity or permission request shows: it asked for a terminal it was not
   * given, asked a form question nobody can be asked, or announced a subagent's session.
   */
  onReach(): void;
};

/** For a listener whose session may use tools: that it reached for one changes nothing. */
export const REACH_UNHEEDED = (): void => undefined;

export abstract class AgentSession {
  abstract readonly id: string;
  abstract readonly controls: SessionControls;
  abstract readonly resumed: boolean;
  /** The agent takes images in a prompt; otherwise they go to the task's folder like other files. */
  abstract readonly acceptsImages: boolean;
  abstract prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, TurnFailure>>;
  abstract cancel(): Promise<void>;
  abstract setMode(modeId: string): Promise<Result<void, AgentRequestFailure>>;
  abstract setModel(modelId: string): Promise<Result<void, AgentRequestFailure>>;
  /** How hard the agent thinks: one of the efforts its controls offer for the current model. */
  abstract setEffort(effortId: string): Promise<Result<void, AgentRequestFailure>>;
  abstract close(): Promise<void>;
}

export type SessionRequest = {
  readonly harness: Harness;
  readonly cwd: string;
  readonly instructions: string;
  readonly listener: AgentSessionListener;
  readonly resumeSessionId?: string;
  /**
   * The instructions differ from those the resumed session last received. A harness that takes no system prompt is told
   * them in the next prompt, once.
   */
  readonly instructionsChanged?: boolean;
  /** The office's own tools, for this session's agent. */
  readonly tools?: ToolEndpoint;
  /** More MCP servers the agent starts itself, such as its test browser. */
  readonly servers?: readonly StdioToolServer[];
  /**
   * Keeps what the folder holds for the agent from running or instructing it: its settings' hooks, sign-in command and
   * environment values, its MCP servers and its instruction files. The person's own settings and the computer's managed
   * settings apply. The harness's adapter may still read the folder's settings for what the session starts with, such as
   * the model list, the model and the mode. Where the harness can be opened so; elsewhere this changes nothing.
   */
  readonly ownSettingsOnly?: true;
  /**
   * The agent gets no tools of its own, none of the user's MCP servers and no hooks, and its harness keeps no record of
   * the session, where the harness can be opened so; elsewhere this changes nothing. Where the computer's managed settings
   * refuse it, the session fails to open with a `ToollessRefusedFailure`.
   */
  readonly toolless?: true;
  /** Where the agent's commands run when it asks the office for a terminal; without it, the office has none to give. */
  readonly terminals?: AgentTerminals;
};

/** A command an agent asks the office to run in a terminal. */
export type AgentTerminalRun = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** What it would run, for the limits to read. */
  readonly words: CommandWords;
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
export abstract class AgentTerminals {
  abstract create(run: AgentTerminalRun): Promise<Result<string, Failure>>;
  abstract output(terminalId: string): Result<AgentTerminalOutput, Failure>;
  abstract waitForExit(
    terminalId: string,
  ): Promise<Result<{ readonly exitCode?: number }, Failure>>;
  abstract kill(terminalId: string): Result<void, Failure>;
  /** The agent is done with it: what still runs is stopped; the tab stays for the user to read and close. */
  abstract release(terminalId: string): Result<void, Failure>;
}

export type ConnectionFailure = HarnessUnavailableFailure | HarnessAuthenticationFailure;

/** A session a harness keeps, started anywhere: its id, and what the harness says of it. */
export type ListedSession = {
  readonly sessionId: string;
  readonly title?: string;
  readonly updatedAt?: string;
};

/** The sessions a harness keeps for a folder, and whether it can pick one of them up again. */
export type SessionListing = {
  readonly sessions: readonly ListedSession[];
  readonly resumable: boolean;
};

export abstract class AgentRuntime {
  abstract openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>>;
  abstract probe(
    harness: Harness,
  ): Promise<Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure>>;
  abstract authenticate(
    harness: Harness,
    methodId: string,
  ): Promise<Result<void, ConnectionFailure>>;
  /** Who the harness is signed in as; `unknown` when its agent does not say. */
  abstract signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>>;
  /** Signs the harness out, when its agent can. */
  abstract signOut(harness: Harness): Promise<Result<void, ConnectionFailure>>;
  /** The sessions the harness keeps for a folder; none when it cannot list them. */
  abstract listSessions(
    harness: Harness,
    cwd: string,
  ): Promise<Result<SessionListing, ConnectionFailure>>;
  /** Stops the harness checks and terminal sign-ins under way, and starts no other. */
  abstract stopChecks(): Promise<void>;
  abstract shutdown(): Promise<void>;
}
