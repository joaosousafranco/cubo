import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { AgentActivity, SessionControls, Usage } from '#shared/kernel/AgentActivity';
import {
  type CompactionLimit,
  type CompactionReason,
  type CompactionRecord,
  compactCommandFor,
  effectiveLimit,
  type SessionCommand,
} from '#shared/kernel/Compaction';
import type { TurnTokens } from '#shared/kernel/Tokens';

import type { AgentRequestFailure } from '../../models/harness/failures/AgentRequestFailure';
import type { AgentTurnFailure } from '../../models/harness/failures/AgentTurnFailure';
import type { Harness } from '../../models/harness/Harness';
import type { AgentSession, AgentSessionListener, PromptContent, TurnEnd } from '../../ports/AgentRuntime';
import type { Clock } from '../../ports/System';
import type { SettingsProvider } from '../tasks/TaskRunner';

/** After a compaction that did not help, the context grows by this share of the limit before the office tries again. */
const BACKOFF_SHARE = 0.2;

/** What still reaches the office while it compacts: what the agent says and does then is its own business. */
const KEPT_WHILE_COMPACTING: ReadonlySet<AgentActivity['type']> = new Set(['usage', 'commands', 'controls', 'title']);

/** Adds two turns' tokens; either alone when the other is unknown. */
export function addTokens(a: TurnTokens | undefined, b: TurnTokens | undefined): TurnTokens | undefined {
  if (!a || !b) return a ?? b;
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cachedRead: a.cachedRead + b.cachedRead,
    cachedWrite: a.cachedWrite + b.cachedWrite,
    total: a.total + b.total,
  };
}

/** What the office knows of a session's context: its last usage report and the commands its agent offers. */
export class ContextWatch {
  usage: Usage | undefined;
  advertised: readonly SessionCommand[];
  /** True while the office's own prompt runs. */
  private own = false;
  /** The last usage report during the office's own prompt. */
  private seen: Usage | undefined;
  readonly listener: AgentSessionListener;

  constructor(
    harness: Harness,
    readonly outer: AgentSessionListener,
  ) {
    this.advertised = harness.probe?.commands ?? [];
    this.listener = {
      onActivity: (activity) => this.observe(activity),
      onPermission: (request) => outer.onPermission(request),
    };
  }

  /** The office's own prompt starts: from now until it ends, what the agent says stays here. */
  beginOwn(): void {
    this.own = true;
    this.seen = undefined;
  }

  /** The office's own prompt ended; the last usage reported while it ran. */
  endOwn(): Usage | undefined {
    this.own = false;
    return this.seen;
  }

  private observe(activity: AgentActivity): void {
    if (activity.type === 'usage') {
      this.usage = activity.usage;
      if (this.own) this.seen = activity.usage;
    }
    if (activity.type === 'commands') this.advertised = activity.commands;
    if (this.own && !KEPT_WHILE_COMPACTING.has(activity.type)) return;
    this.outer.onActivity(activity);
  }
}

/** How the office's compaction turn ended: compacted (its tokens), or stopped by the user. */
type Compacted =
  | { readonly stopped: false; readonly tokens?: TurnTokens }
  | { readonly stopped: true; readonly end: TurnEnd };

/** An agent's session that compacts its context when it grows over the user's limits; otherwise it is the session. */
export class CompactingSession implements AgentSession {
  private readonly backoff: Partial<Record<CompactionReason, number>> = {};

  constructor(
    private readonly inner: AgentSession,
    private readonly watch: ContextWatch,
    private readonly harness: Harness,
    private readonly settings: SettingsProvider,
    private readonly clock: Clock,
  ) {}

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

  async prompt(content: readonly PromptContent[]): Promise<Result<TurnEnd, AgentTurnFailure>> {
    const compacted = await this.compactIfDue('between-turns', this.settings.current().compaction.betweenTurns);
    if (compacted?.stopped) return Ok(compacted.end);
    const [end, failure] = await this.inner.prompt(content);
    if (failure) return Fail(failure);
    const tokens = addTokens(compacted?.tokens, end.tokens);
    return Ok({ stopReason: end.stopReason, ...(tokens ? { tokens } : {}) });
  }

  cancel(): Promise<void> {
    return this.inner.cancel();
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
    return this.inner.close();
  }

  /** The context's size, the limit it is over and the command to compact with, when a compaction for `reason` is due. */
  private due(
    reason: CompactionReason,
    setting: CompactionLimit,
  ): { before: number; limit: number; command: string } | undefined {
    const usage = this.watch.usage;
    if (!usage) return undefined;
    const limit = effectiveLimit(setting, usage.size);
    if (limit === undefined || usage.used < limit) return undefined;
    const failedAt = this.backoff[reason];
    if (failedAt !== undefined && usage.used < failedAt + limit * BACKOFF_SHARE) return undefined;
    const command = compactCommandFor(this.harness.compaction, this.watch.advertised);
    return command ? { before: usage.used, limit, command } : undefined;
  }

  private async compactIfDue(reason: CompactionReason, setting: CompactionLimit): Promise<Compacted | undefined> {
    const due = this.due(reason, setting);
    if (!due) return undefined;
    this.watch.outer.onActivity({ type: 'compacting', active: true });
    this.watch.beginOwn();
    const [end, failure] = await this.inner.prompt([{ type: 'text', text: `/${due.command}` }]);
    const seen = this.watch.endOwn();
    if (end?.stopReason === 'cancelled') {
      this.watch.outer.onActivity({ type: 'compacting', active: false });
      return { stopped: true, end };
    }
    const after = seen?.used;
    const failed = Boolean(failure) || end?.stopReason !== 'end_turn' || (after !== undefined && after >= due.limit);
    const record: CompactionRecord = {
      at: this.clock.now(),
      reason,
      before: due.before,
      ...(after !== undefined ? { after } : {}),
      ...(failed ? { failed: true } : {}),
    };
    if (failed) this.backoff[reason] = after ?? due.before;
    else delete this.backoff[reason];
    // With no report since, the last one is from before the compaction: wait for the next before judging again.
    if (after === undefined) this.watch.usage = undefined;
    this.watch.outer.onActivity({ type: 'compaction', record });
    this.watch.outer.onActivity({ type: 'compacting', active: false });
    return { stopped: false, ...(end?.tokens ? { tokens: end.tokens } : {}) };
  }
}
