import type {
  AgentActivity,
  SessionControls,
  ToolStatus,
  Usage,
} from '@cubo/contract/kernel/AgentActivity';
import type {
  Compaction,
  CompactionLimit,
  CompactionReason,
  CompactionRecord,
  SessionCommand,
} from '@cubo/contract/kernel/Compaction';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentRequestFailure } from '../../models/AgentRequestFailure';
import type { AgentTurnFailure } from '../../models/AgentTurnFailure';
import type { Harness } from '../../models/Harness';
import type {
  AgentSession,
  AgentSessionListener,
  PromptContent,
  TurnEnd,
} from '../../ports/AgentRuntime';
import type { Clock } from '../../ports/System';
import type { SettingsService } from '../settings-service/SettingsService';

/** After a compaction that did not help, the context grows by this share of the limit before the office tries again. */
const BACKOFF_SHARE = 0.2;

/** What the office tells an agent after it compacted the agent's context in the middle of a turn. */
export const CONTINUE_MESSAGE =
  'Your context was compacted to save space. Continue the task where you left off.';

/** What still reaches the office while it compacts: what the agent says and does then is its own business. */
const KEPT_WHILE_COMPACTING: ReadonlySet<AgentActivity['type']> = new Set([
  'usage',
  'commands',
  'controls',
  'title',
]);

const OPEN_TOOL: ReadonlySet<ToolStatus | undefined> = new Set(['pending', 'in_progress']);
const CLOSED_TOOL: ReadonlySet<ToolStatus | undefined> = new Set(['completed', 'failed']);

/** The office's own prompts: the compact command, hidden; the continue message, whose turn is the agent's own work. */
type OwnPrompt = 'compact' | 'continue';

/** What the office knows of a session's context: its last usage report and the commands its agent offers. */
export class ContextWatch {
  usage: Usage | undefined;
  advertised: readonly SessionCommand[];
  /** The office's own prompt that runs, if one does. */
  private own: OwnPrompt | undefined;
  /** The last usage report during the office's own prompt. */
  private seen: Usage | undefined;
  /** The tool calls of the running turn that have not finished. */
  readonly openTools = new Set<string>();
  /** The permission questions the agent is waiting on. */
  openQuestions = 0;
  /** Called after each activity and answered question, so the session can see whether it may stop the turn now. */
  onChange: (() => void) | undefined;
  readonly listener: AgentSessionListener;

  constructor(
    harness: Harness,
    readonly outer: AgentSessionListener,
  ) {
    this.advertised = harness.probe?.commands ?? [];
    this.listener = {
      onActivity: (activity) => this.observe(activity),
      onReach: () => outer.onReach(),
      onPermission: async (request, reviewInput) => {
        this.openQuestions += 1;
        const decision = await outer.onPermission(request, reviewInput);
        this.openQuestions -= 1;
        this.onChange?.();
        return decision;
      },
    };
  }

  /** True while the office runs the compact command. */
  get compacting(): boolean {
    return this.own === 'compact';
  }

  /** The office's own prompt starts: until it ends, the agent's echo of it, and with the compact command all it says, stay here. */
  beginOwn(own: OwnPrompt): void {
    this.own = own;
    this.seen = undefined;
  }

  /** The office's own prompt ended; the last usage reported while it ran. */
  endOwn(): Usage | undefined {
    this.own = undefined;
    return this.seen;
  }

  private observe(activity: AgentActivity): void {
    if (activity.type === 'usage') {
      this.usage = activity.usage;
      if (this.own) this.seen = activity.usage;
    }
    if (activity.type === 'commands') this.advertised = activity.commands;
    if (activity.type === 'tool') this.track(activity.toolCallId, activity.status);
    if (this.shows(activity)) this.outer.onActivity(activity);
    this.onChange?.();
  }

  private track(toolCallId: string, status: ToolStatus | undefined): void {
    if (OPEN_TOOL.has(status)) this.openTools.add(toolCallId);
    if (CLOSED_TOOL.has(status)) this.openTools.delete(toolCallId);
  }

  private shows(activity: AgentActivity): boolean {
    if (this.own === 'compact') return KEPT_WHILE_COMPACTING.has(activity.type);
    return !(this.own === 'continue' && activity.type === 'message' && activity.role === 'user');
  }
}

/** A compaction that is due: the context's size, the limit it is over and the command to compact with. */
type Due = { readonly before: number; readonly limit: number; readonly command: string };

/** How the office's compaction turn ended: compacted (its tokens), or stopped by the user. */
type Compacted =
  | { readonly stopped: false; readonly tokens?: TurnTokens }
  | { readonly stopped: true; readonly end: TurnEnd };

/** An agent's session that compacts its context when it grows over the user's limits; otherwise it is the session. */
export class CompactingSession implements AgentSession {
  private readonly backoff: Partial<Record<CompactionReason, number>> = {};
  /** True while a turn of the agent's own work runs: the user's prompt, or its continuation. */
  private working = false;
  /** The mid-turn compaction the office stopped the running turn for. */
  private stoppedFor: Due | undefined;
  /** The user stopped the prompt. */
  private userCancel = false;
  /** Closed by its owner: a compaction that ends after this records nothing and sends nothing more. */
  private closed = false;

  constructor(
    private readonly inner: AgentSession,
    private readonly watch: ContextWatch,
    private readonly harness: Harness,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly compaction: Compaction,
  ) {
    watch.onChange = () => this.trySafePoint();
  }

  get id(): string {
    return this.inner.id;
  }

  get controls(): SessionControls {
    return this.inner.controls;
  }

  get resumed(): boolean {
    return this.inner.resumed;
  }

  get acceptsImages(): boolean {
    return this.inner.acceptsImages;
  }

  /**
   * Sends `content`, compacting first when the context is over the between-turns limit. When it passes the mid-turn limit
   * while the agent works, the office stops the turn at a safe point, compacts and asks the agent to continue: the prompt
   * ends with the last of those turns, and their tokens add up.
   */
  async prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, AgentTurnFailure>> {
    this.userCancel = false;
    const compacted = await this.compactIfDue(
      'between-turns',
      this.settings.current().compaction.betweenTurns,
    );
    if (compacted?.stopped) return Ok({ ...compacted.end, unsent: true });
    let tokens = compacted?.tokens;
    // Stopped since the prompt was asked for, perhaps while a compaction finished anyway: the prompt is not sent. An agent
    // may drop one cancelled this early, so the caller is told it never had it.
    if (this.userCancel) return Ok({ ...this.withTokens('cancelled', tokens), unsent: true });
    let next = content;
    let continuing = false;
    for (;;) {
      const [end, failure] = await this.work(next, continuing);
      if (failure) return Fail(failure);
      tokens = this.addTokens(tokens, end.tokens);
      const due = this.stoppedFor;
      this.stoppedFor = undefined;
      if (!due || end.stopReason !== 'cancelled' || this.userCancel)
        return Ok(this.withTokens(end.stopReason, tokens));
      const midTurn = await this.compact('mid-turn', due);
      if (midTurn.stopped)
        return Ok(this.withTokens('cancelled', this.addTokens(tokens, midTurn.end.tokens)));
      tokens = this.addTokens(tokens, midTurn.tokens);
      if (this.userCancel) return Ok(this.withTokens('cancelled', tokens));
      next = [{ type: 'text', text: CONTINUE_MESSAGE }];
      continuing = true;
    }
  }

  async cancel(): Promise<void> {
    this.userCancel = true;
    await this.inner.cancel();
  }

  setMode(modeId: string): Promise<Result<void, AgentRequestFailure>> {
    return this.inner.setMode(modeId);
  }

  setModel(modelId: string): Promise<Result<void, AgentRequestFailure>> {
    return this.inner.setModel(modelId);
  }

  setEffort(effortId: string): Promise<Result<void, AgentRequestFailure>> {
    return this.inner.setEffort(effortId);
  }

  close(): Promise<void> {
    this.closed = true;
    return this.inner.close();
  }

  /** Adds two turns' tokens; either alone when the other is unknown. */
  private addTokens(a: TurnTokens | undefined, b: TurnTokens | undefined): TurnTokens | undefined {
    if (!a || !b) return a ?? b;
    return {
      input: a.input + b.input,
      output: a.output + b.output,
      cachedRead: a.cachedRead + b.cachedRead,
      cachedWrite: a.cachedWrite + b.cachedWrite,
      total: a.total + b.total,
    };
  }

  private withTokens(stopReason: TurnEnd['stopReason'], tokens: TurnTokens | undefined): TurnEnd {
    return { stopReason, ...(tokens ? { tokens } : {}) };
  }

  /** The context's size, the limit it is over and the command to compact with, when a compaction for `reason` is due. */
  private due(reason: CompactionReason, setting: CompactionLimit): Due | undefined {
    const usage = this.watch.usage;
    if (!usage) return undefined;
    const limit = this.compaction.effectiveLimit(setting, usage.size);
    if (limit === undefined || usage.used < limit) return undefined;
    const failedAt = this.backoff[reason];
    if (failedAt !== undefined && usage.used < failedAt + limit * BACKOFF_SHARE) return undefined;
    const command = this.compaction.compactCommandFor(
      this.harness.compaction,
      this.watch.advertised,
    );
    return command ? { before: usage.used, limit, command } : undefined;
  }

  /** One turn of the agent's work: the user's prompt, or after a mid-turn compaction the continue message. */
  private async work(
    content: readonly PromptContent[],
    continuing: boolean,
  ): Promise<Result<TurnEnd, AgentTurnFailure>> {
    this.watch.openTools.clear();
    this.working = true;
    if (continuing) this.watch.beginOwn('continue');
    const result = await this.inner.prompt(content);
    if (continuing) this.watch.endOwn();
    this.working = false;
    return result;
  }

  /** Stops the running turn for a mid-turn compaction when one is due and the agent is between tool calls and questions. */
  private trySafePoint(): void {
    if (!this.working || this.stoppedFor || this.watch.compacting) return;
    if (this.watch.openTools.size > 0 || this.watch.openQuestions > 0) return;
    const due = this.due('mid-turn', this.settings.current().compaction.midTurn);
    if (!due) return;
    this.stoppedFor = due;
    void this.inner.cancel();
  }

  private async compactIfDue(
    reason: CompactionReason,
    setting: CompactionLimit,
  ): Promise<Compacted | undefined> {
    const due = this.due(reason, setting);
    return due ? this.compact(reason, due) : undefined;
  }

  private async compact(reason: CompactionReason, due: Due): Promise<Compacted> {
    this.watch.outer.onActivity({ type: 'compacting', active: true });
    this.watch.beginOwn('compact');
    const [end, failure] = await this.inner.prompt([{ type: 'text', text: `/${due.command}` }]);
    const seen = this.watch.endOwn();
    if (end?.stopReason === 'cancelled' || this.closed) {
      this.watch.outer.onActivity({ type: 'compacting', active: false });
      return {
        stopped: true,
        end: end?.stopReason === 'cancelled' ? end : { stopReason: 'cancelled' },
      };
    }
    const after = seen?.used;
    const failed =
      Boolean(failure) ||
      end?.stopReason !== 'end_turn' ||
      (after !== undefined && after >= due.limit);
    const record: CompactionRecord = {
      at: this.clock.now(),
      reason,
      before: due.before,
      ...(after !== undefined ? { after } : {}),
      ...(failed ? { failed: true } : {}),
    };
    if (failed) this.backoff[reason] = after ?? due.before;
    else delete this.backoff[reason];
    // A mid-turn compaction that left the context over the between-turns limit would be tried again before the next
    // prompt: that limit waits for the context to grow, as after a failed compaction.
    if (reason === 'mid-turn' && seen) {
      const betweenTurns = this.compaction.effectiveLimit(
        this.settings.current().compaction.betweenTurns,
        seen.size,
      );
      if (betweenTurns !== undefined && seen.used >= betweenTurns)
        this.backoff['between-turns'] = seen.used;
    }
    // With no report since, the last one is from before the compaction: wait for the next before judging again.
    if (after === undefined) this.watch.usage = undefined;
    this.watch.outer.onActivity({ type: 'compaction', record });
    this.watch.outer.onActivity({ type: 'compacting', active: false });
    return { stopped: false, ...(end?.tokens ? { tokens: end.tokens } : {}) };
  }
}
