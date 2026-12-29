import type { AgentActivity, SessionControls } from '@cubo/contract/kernel/AgentActivity';
import type { HarnessSignIn } from '@cubo/contract/kernel/HarnessSignIn';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { AgentRequestFailure } from '../src/domain/models/AgentRequestFailure';
import { AgentTurnFailure } from '../src/domain/models/AgentTurnFailure';
import type { Harness, HarnessProbe } from '../src/domain/models/Harness';
import type { PermissionDecision } from '../src/domain/models/PermissionPolicy';
import type { ReviewInput } from '../src/domain/models/ReviewInput';
import type { PermissionRequest } from '../src/domain/models/Task';
import type {
  AgentRuntime,
  AgentSession,
  AgentSessionListener,
  ConnectionFailure,
  PromptContent,
  SessionListing,
  SessionRequest,
  TurnEnd,
  TurnFailure,
} from '../src/domain/ports/AgentRuntime';

type PendingTurn = { resolve: (result: Result<TurnEnd, TurnFailure>) => void };

export class FakeAgentSession implements AgentSession {
  readonly prompts: string[] = [];
  readonly modes: string[] = [];
  readonly models: string[] = [];
  readonly efforts: string[] = [];
  cancelled = 0;
  closed = false;
  requestFailure: AgentRequestFailure | undefined;
  private pending: PendingTurn | undefined;
  /**
   * With `startsLate`, a turn starts only at `startTurn` or when it ends: a cancel before that drops the prompt, as a real
   * adapter does with one it is still preparing or has queued.
   */
  startsLate = false;
  private unstarted: string | undefined;
  /** The prompts the agent took in, preamble included: what it knows of the conversation. */
  readonly received: string[] = [];
  /** Told ahead of the next prompt only, as on a harness that takes no system prompt. */
  preamble: string | undefined;

  constructor(
    readonly id: string,
    public controls: SessionControls,
    readonly resumed: boolean,
    private readonly listener: AgentSessionListener,
    readonly acceptsImages = true,
  ) {}

  /** Every prompt as it was sent, block by block. */
  readonly contents: (readonly PromptContent[])[] = [];

  prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, TurnFailure>> {
    this.contents.push(content);
    const text = content
      .map((block) => (block.type === 'text' ? block.text : `[${block.mimeType}]`))
      .join('');
    this.prompts.push(text);
    this.unstarted = `${this.preamble ?? ''}${text}`;
    this.preamble = undefined;
    if (!this.startsLate) this.startTurn();
    return new Promise((resolve) => {
      this.pending = { resolve };
    });
  }

  /** Keeps the turn running after a cancel, until the test ends it. */
  holdCancel = false;

  async cancel(): Promise<void> {
    this.cancelled += 1;
    this.unstarted = undefined;
    if (!this.holdCancel) this.finishTurn('cancelled');
  }

  /** Keeps a mode change waiting until the test ends it. */
  holdMode = false;
  private switching: (() => void) | undefined;

  finishMode(): void {
    this.switching?.();
  }

  async setMode(modeId: string): Promise<Result<void, AgentRequestFailure>> {
    this.modes.push(modeId);
    if (this.holdMode) await new Promise<void>((resolve) => (this.switching = resolve));
    if (this.requestFailure) return Fail(this.requestFailure);
    this.controls = { ...this.controls, currentModeId: modeId };
    return Ok(undefined);
  }

  async setModel(modelId: string): Promise<Result<void, AgentRequestFailure>> {
    this.models.push(modelId);
    return this.requestFailure ? Fail(this.requestFailure) : Ok(undefined);
  }

  async setEffort(effortId: string): Promise<Result<void, AgentRequestFailure>> {
    this.efforts.push(effortId);
    return this.requestFailure ? Fail(this.requestFailure) : Ok(undefined);
  }

  /** Keeps a close waiting until the test ends it, as an agent slow to end its session does. */
  holdClose = false;
  private closing: (() => void) | undefined;

  async close(): Promise<void> {
    this.closed = true;
    if (this.holdClose) await new Promise<void>((resolve) => (this.closing = resolve));
  }

  finishClose(): void {
    this.closing?.();
  }

  get turnRunning(): boolean {
    return this.pending !== undefined;
  }

  emit(activity: AgentActivity): void {
    this.listener.onActivity(activity);
  }

  requestPermission(
    request: Omit<PermissionRequest, 'requestedAt'>,
    reviewInput?: ReviewInput,
  ): Promise<PermissionDecision> {
    return this.listener.onPermission(request, reviewInput);
  }

  reach(): void {
    this.listener.onReach();
  }

  startTurn(): void {
    if (this.unstarted !== undefined) this.received.push(this.unstarted);
    this.unstarted = undefined;
  }

  finishTurn(stopReason: TurnEnd['stopReason'] = 'end_turn', tokens?: TurnTokens): void {
    this.startTurn();
    const pending = this.pending;
    this.pending = undefined;
    pending?.resolve(Ok({ stopReason, ...(tokens ? { tokens } : {}) }));
  }

  /** Fails the turn: with the agent's message, or with the failure given, such as a sign-in that ran out. */
  failTurn(failure: string | TurnFailure): void {
    const pending = this.pending;
    this.pending = undefined;
    pending?.resolve(Fail(typeof failure === 'string' ? new AgentTurnFailure(failure) : failure));
  }
}

export class FakeAgentRuntime implements AgentRuntime {
  readonly requests: SessionRequest[] = [];
  readonly sessions: FakeAgentSession[] = [];
  nextFailure: ConnectionFailure | undefined;
  controls: SessionControls = {
    modes: [
      { id: 'default', name: 'Manual' },
      { id: 'plan', name: 'Plan' },
    ],
    currentModeId: 'default',
    models: [
      { id: 'opus', name: 'Opus' },
      { id: 'sonnet', name: 'Sonnet' },
    ],
    currentModelId: 'opus',
  };
  supportsResume = true;
  acceptsImages = true;
  probeResult: Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure> = Ok({
    agentName: 'Fake agent',
    agentVersion: '1.0.0',
    models: [],
    modes: [],
    authMethods: [],
    supportsResume: true,
    needsSignIn: false,
  });
  authenticated: string[] = [];
  shutDown = false;
  checksStopped = false;

  /** Keeps a session opening until the test ends it, as an agent slow to start one does. */
  holdOpen = false;
  private opening: (() => void) | undefined;
  /** Makes the sessions opened from now on hold their mode changes. */
  holdMode = false;

  /** Makes the sessions opened from now on hold their close. */
  holdClose = false;

  finishOpen(): void {
    this.opening?.();
  }

  async openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>> {
    this.requests.push(request);
    if (this.holdOpen) await new Promise<void>((resolve) => (this.opening = resolve));
    if (this.nextFailure) {
      const failure = this.nextFailure;
      this.nextFailure = undefined;
      return Fail(failure);
    }
    const resumed = Boolean(request.resumeSessionId) && this.supportsResume;
    const id = resumed ? request.resumeSessionId! : `session-${this.sessions.length + 1}`;
    const session = new FakeAgentSession(
      id,
      this.controls,
      resumed,
      request.listener,
      this.acceptsImages,
    );
    session.holdMode = this.holdMode;
    session.holdClose = this.holdClose;
    this.sessions.push(session);
    return Ok(session);
  }

  async probe(
    _harness: Harness,
  ): Promise<Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure>> {
    return this.probeResult;
  }

  /** The sessions each harness keeps, by harness id; set a failure to make listing fail. */
  listings: Record<string, Result<SessionListing, ConnectionFailure>> = {};
  readonly listed: string[] = [];

  async listSessions(
    harness: Harness,
    cwd: string,
  ): Promise<Result<SessionListing, ConnectionFailure>> {
    this.listed.push(`${harness.id}:${cwd}`);
    return this.listings[harness.id] ?? Ok({ sessions: [], resumable: true });
  }

  async authenticate(harness: Harness, methodId: string): Promise<Result<void, ConnectionFailure>> {
    this.authenticated.push(`${harness.id}:${methodId}`);
    return Ok(undefined);
  }

  /** Who each harness is signed in as, by harness id; signing one out sets it signed out. */
  signIns: Record<string, Result<HarnessSignIn, ConnectionFailure>> = {};
  readonly signedOut: string[] = [];
  signOutFailure: ConnectionFailure | undefined;

  async signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>> {
    return this.signIns[harness.id] ?? Ok({ state: 'unknown', accounts: [], canSignOut: false });
  }

  async signOut(harness: Harness): Promise<Result<void, ConnectionFailure>> {
    if (this.signOutFailure) return Fail(this.signOutFailure);
    this.signedOut.push(harness.id);
    this.signIns[harness.id] = Ok({ state: 'signedOut', accounts: [], canSignOut: true });
    return Ok(undefined);
  }

  async stopChecks(): Promise<void> {
    this.checksStopped = true;
  }

  async shutdown(): Promise<void> {
    this.shutDown = true;
  }

  get lastSession(): FakeAgentSession {
    return this.sessions.at(-1)!;
  }
}
