import type { ActionKind } from '@cubo/contract/kernel/Autonomy';
import type { PermissionReview, ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import type { ReviewInput } from '../../models/ReviewInput';
import type { Rule } from '../../models/Rule';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ReviewedAction, RuleReviewing } from '../../models/RuleReviewing';
import {
  REUSE_DECISIONS,
  REVIEW_TIER,
  REVIEW_TIMEOUT_MS,
  TASK_REVIEW_BUDGET,
  UNREVIEWED_ROWS,
} from '../../models/RuleReviewPolicy';
import type { RuleReviewVerdict } from '../../models/RuleReviewVerdict';
import type { PermissionRequest, Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeSecrets } from '../../ports/OfficeSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator, TextDigest } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle, type OracleAskFailure } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';

/** A check that came to a verdict: the only kind that is kept. */
type Decision = Extract<RuleReviewVerdict, { kind: 'none' | 'block' | 'ask' }>;

/** What a task's checks have decided, held while the office runs. */
type TaskReviews = {
  rulesVersion: number;
  readonly decisions: Map<string, Decision>;
};

/** One request to check, as both askings of it see it. */
type Asked = {
  readonly task: Task;
  readonly request: PermissionRequest;
  readonly row: ActionKind;
  readonly signal: AbortSignal;
  readonly input: ReviewInput | undefined;
  readonly deadline: Deadline;
};

/** The one time limit of a check, however often it asks. */
type Deadline = { readonly ends: number; readonly passed: AbortSignal };

/** What a check that asks says of itself: who judged it, and which of the shared checks it was. */
type Judge = Required<Pick<PermissionReview, 'harnessId' | 'checks'>>;

/** One asking: its verdict, and whether the rules changed before it came. */
type Checked = { readonly verdict: RuleReviewVerdict; readonly stale: boolean };

/** How strict a decision is: of two for the same request, the stricter is kept. */
const STRICTNESS: Readonly<Record<Decision['kind'], number>> = { none: 0, ask: 1, block: 2 };

/**
 * Checks a task's permission request against the rules written as sentences. It asks a model which of them the action
 * falls under and takes the strictest; a check that cannot be made says so and is never taken for "no rule applies".
 * "No rule applies" and "ask" hold only for the rules as they stand: when they change while the model is asked, it is
 * asked again. A block stands.
 * The model reads the request's full text, never a part of it: a request without it, or with a longer one, is not asked
 * about, and "no rule applies" is not taken for one that had something hidden. A task and its sub-tasks share one budget
 * of checks. Checks of one task may run at once: each asks and counts on its own.
 */
@Injectable()
export class RuleReviewer {
  private readonly tasks = new Map<string, TaskReviews>();
  /** The checks used, by root task. */
  private readonly used = new Map<string, number>();

  constructor(
    private readonly rulesService: RulesService,
    private readonly reviewing: RuleReviewing,
    private readonly oracle: OfficeOracle,
    private readonly settings: SettingsService,
    private readonly officeSecrets: OfficeSecrets,
    private readonly digest: TextDigest,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly usage: UsageLedger,
    private readonly journal: TaskJournal,
    private readonly taskLifecycle: TaskLifecycle,
  ) {}

  /** Whether any rule written as a sentence applies to the task: with none, nothing is checked. */
  applies(task: Task): boolean {
    return this.rulesService.sentenceRulesFor(task).length > 0;
  }

  /** The verdict on a request that is not judged, for a reason the caller found: the person looks. */
  unjudged(task: Task, cause: ReviewFailureCause): RuleReviewVerdict {
    return this.namingUnchecked(task, this.failed(cause, 0));
  }

  /**
   * `input` is the request's full text. Without it, or with nothing in it that says what would run, the check fails.
   */
  async check(
    task: Task,
    request: PermissionRequest,
    row: ActionKind | 'plan',
    signal: AbortSignal,
    input?: ReviewInput,
  ): Promise<RuleReviewVerdict> {
    if (row === 'plan' || request.question || UNREVIEWED_ROWS.includes(row)) return { kind: 'off' };
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), REVIEW_TIMEOUT_MS);
    const deadline = {
      ends: Date.parse(this.clock.now()) + REVIEW_TIMEOUT_MS,
      passed: late.signal,
    };
    try {
      const asked = { task, request, row, signal, input, deadline };
      return this.namingUnchecked(task, await this.judged(asked));
    } finally {
      clearTimeout(timer);
    }
  }

  /** Lets go of a task's decisions once it has ended, and of each budget no open task shares any more. */
  forget(taskId: string): void {
    this.tasks.delete(taskId);
    const working = this.journal
      .all()
      .filter((task) => task.id !== taskId && this.taskLifecycle.isOpen(task));
    const shared = new Set(working.map((task) => this.rootOf(task)));
    for (const root of this.used.keys()) if (!shared.has(root)) this.used.delete(root);
  }

  private async judged(asked: Asked): Promise<RuleReviewVerdict> {
    const first = await this.underCurrentRules(asked);
    if (!first.stale || !this.holdsOnlyForItsRules(first.verdict)) return first.verdict;
    const second = await this.underCurrentRules(asked);
    return second.stale ? this.failed('error', 0) : second.verdict;
  }

  /** A block stands whatever the rules become; "no rule applies", hidden or not, and "ask" do not. */
  private holdsOnlyForItsRules(verdict: RuleReviewVerdict): boolean {
    if (verdict.kind === 'failed') {
      const { cause } = verdict.review;
      return cause === 'hidden' || cause === 'invisible' || cause === 'unclear';
    }
    return verdict.kind === 'none' || verdict.kind === 'ask';
  }

  /** A failed check says which of the rules that block the request was not held against. */
  private namingUnchecked(task: Task, verdict: RuleReviewVerdict): RuleReviewVerdict {
    if (verdict.kind !== 'failed') return verdict;
    const unchecked = this.reviewing
      .aliased(this.rulesService.sentenceRulesFor(task))
      .filter((rule) => rule.outcome === 'block')
      .map((rule) => rule.sentence);
    if (unchecked.length === 0) return verdict;
    return { ...verdict, review: { ...verdict.review, unchecked } };
  }

  private async underCurrentRules(asked: Asked): Promise<Checked> {
    const { task, request, row, input } = asked;
    const settled = (verdict: RuleReviewVerdict) => ({ verdict, stale: false });
    const rules = this.rulesService.sentenceRulesFor(task);
    if (rules.length === 0) return settled({ kind: 'off' });
    const version = this.rulesService.version;
    const reviews = this.reviewsOf(task.id, version);
    // Nested too deeply or with too many values: never written out, let alone judged.
    if (input?.tooLong || (input && this.reviewing.tooLarge(input)))
      return settled(this.failed('too-long', 0));
    if (request.partlyUnread) return settled(this.failed('missing', 0));
    if (!input || !this.reviewing.saysWhatRuns(input, request.toolKind))
      return settled(this.failed('missing', 0));
    const action = this.reviewing.read(input);
    if (!action) return settled(this.failed('too-long', 0));
    const harnessId = this.settings.current().officeHarnessId;
    const text = this.reviewing.cacheKey(
      task.id,
      { toolKind: request.toolKind, row, harnessId, rulesVersion: version },
      action,
    );
    const key = REUSE_DECISIONS && text !== undefined ? this.digest.digest(text) : undefined;
    const known = key === undefined ? undefined : reviews.decisions.get(key);
    if (known) return settled(this.again(known));
    const root = this.rootOf(task);
    const used = this.used.get(root) ?? 0;
    if (used >= TASK_REVIEW_BUDGET) return settled(this.spentOut(used));
    this.used.set(root, used + 1);
    const judge = { harnessId, checks: { used: used + 1, limit: TASK_REVIEW_BUDGET } };
    const verdict = await this.ask(asked, action, rules, judge);
    // Rules that changed while the model was asked leave its decision behind them.
    const stale = this.rulesService.version !== version;
    if (stale || key === undefined || verdict.kind === 'off' || verdict.kind === 'failed')
      return { verdict, stale };
    return { verdict: this.keep(reviews, key, verdict), stale };
  }

  /** The task of the user's that this one is part of, through every task between; itself when it is no sub-task. */
  private rootOf(task: Task): string {
    let root = task.id;
    for (let parent = task.parentTaskId; parent; parent = this.journal.get(parent)?.parentTaskId)
      root = parent;
    return root;
  }

  /** No check is left: the request was held against no rule. */
  private spentOut(used: number): RuleReviewVerdict {
    return {
      kind: 'failed',
      review: {
        verdict: 'failed',
        cause: 'budget',
        ms: 0,
        checks: { used, limit: TASK_REVIEW_BUDGET },
      },
    };
  }

  private reviewsOf(taskId: string, rulesVersion: number): TaskReviews {
    const reviews = this.tasks.get(taskId) ?? { rulesVersion, decisions: new Map() };
    this.tasks.set(taskId, reviews);
    if (reviews.rulesVersion !== rulesVersion) {
      reviews.rulesVersion = rulesVersion;
      reviews.decisions.clear();
    }
    return reviews;
  }

  /** Keeps the stricter of this decision and one kept meanwhile for the same request, and gives that one. */
  private keep(reviews: TaskReviews, key: string, decision: Decision): Decision {
    const known = reviews.decisions.get(key);
    if (known && STRICTNESS[known.kind] > STRICTNESS[decision.kind])
      return this.paidBy(known, decision);
    reviews.decisions.set(key, decision);
    return decision;
  }

  /** An earlier decision given for a check that did ask: with that check's model, time, tokens and count. */
  private paidBy(earlier: Decision, asked: Decision): Decision {
    const { model: _model, ms: _ms, tokens: _tokens, checks: _checks, ...said } = earlier.review;
    const { model, ms, tokens, checks } = asked.review;
    return {
      ...earlier,
      review: {
        ...said,
        ms,
        checks,
        ...(model ? { model } : {}),
        ...(tokens ? { tokens } : {}),
      },
    };
  }

  /** A decision used again: nothing was asked, so it cost nothing. */
  private again(decision: Decision): Decision {
    const { tokens: _tokens, checks: _checks, ...review } = decision.review;
    return { ...decision, review: { ...review, ms: 0, cached: true } };
  }

  private async ask(
    { task, request, row, signal, deadline }: Asked,
    action: ReviewedAction,
    rules: readonly Rule[],
    judge: Judge,
  ): Promise<RuleReviewVerdict> {
    const aliased = this.reviewing.aliased(rules);
    const { harnessId } = judge;
    const asked = Date.parse(this.clock.now());
    const elapsed = () => Date.parse(this.clock.now()) - asked;
    const failed = (cause: ReviewFailureCause, cost: Partial<PermissionReview> = {}) =>
      ({
        kind: 'failed',
        review: { verdict: 'failed', cause, ms: elapsed(), ...cost, ...judge },
      }) as const;
    const stopped = AbortSignal.any([signal, deadline.passed]);
    try {
      // Read before anything is sent: what cannot be hidden is not sent.
      const secrets = await this.secretsWithin(stopped);
      if (signal.aborted) return failed('cancelled');
      if (deadline.passed.aborted) return failed('timeout');
      if (!secrets) return failed('error');
      const sent = this.reviewing.sent(action, secrets);
      const [answer, failure] = await this.oracle.askMeasured({
        kind: 'rule-review',
        instruction: this.reviewing.prompt({
          rules: aliased,
          toolKind: request.toolKind,
          row,
          action: sent.text,
          nonce: this.ids.newId('review'),
          invisible: sent.invisible,
        }),
        harnessId,
        scratchOnly: true,
        tier: REVIEW_TIER,
        askingMode: true,
        timeoutMs: deadline.ends - asked,
        signal: stopped,
      });
      if (failure) {
        const late = deadline.passed.aborted && !signal.aborted;
        return failed(late ? 'timeout' : this.causeOf(failure));
      }
      const { text, tokens, modelId } = answer;
      if (tokens) this.spent(task, harnessId, modelId, tokens);
      const cost = {
        ...(modelId ? { model: modelId } : {}),
        ms: elapsed(),
        ...(tokens ? { tokens: this.sentAndReceived(tokens) } : {}),
      };
      if (signal.aborted) return failed('cancelled', cost);
      const [said, unreadable] = this.reviewing.answer(text, aliased);
      if (unreadable) return failed('unreadable', cost);
      const verdict = this.reviewing.verdict(said.cited);
      // A block it names stands. Otherwise, not telling is no answer to a rule it did not name.
      const blocks = aliased.some((rule) => rule.outcome === 'block');
      if (said.unclear && verdict !== 'block' && (verdict === 'none' || blocks))
        return failed('unclear', cost);
      // What does not show may say something else to whoever runs it.
      if (verdict === 'none' && sent.invisible) return failed('invisible', cost);
      // What was hidden may be what a rule is about, so finding none says nothing.
      if (verdict === 'none' && sent.hidden) return failed('hidden', cost);
      const review = {
        verdict,
        ...this.reviewing.reasonShown(said.reason, sent.words, secrets),
        ...cost,
        ...judge,
      };
      if (verdict === 'none') return { kind: verdict, review };
      const { ruleId } = said.cited.find((cited) => cited.outcome === verdict)!;
      return { kind: verdict, rule: rules.find((rule) => rule.id === ruleId)!, review };
    } catch {
      return failed('error');
    }
  }

  /** The office's secrets; none when they cannot be read, or not before `limit` is aborted. */
  private secretsWithin(limit: AbortSignal): Promise<readonly string[] | undefined> {
    return new Promise((resolve, reject) => {
      if (limit.aborted) resolve(undefined);
      else limit.addEventListener('abort', () => resolve(undefined), { once: true });
      void this.officeSecrets
        .list()
        .then(([secrets, unread]) => resolve(unread ? undefined : secrets), reject);
    });
  }

  private failed(cause: ReviewFailureCause, ms: number): RuleReviewVerdict {
    return { kind: 'failed', review: { verdict: 'failed', cause, ms } };
  }

  private causeOf(failure: OracleAskFailure): ReviewFailureCause {
    if (isFailure(HarnessAuthenticationFailure)(failure)) return 'sign-in';
    return failure.stopped ?? 'error';
  }

  /** All that was sent, cached or not, and what came back. */
  private sentAndReceived(tokens: TurnTokens): { input: number; output: number } {
    return {
      input: tokens.input + tokens.cachedRead + tokens.cachedWrite,
      output: tokens.output,
    };
  }

  /** The check's tokens, in the task's own count and under the same usage subject as its turns. */
  private spent(
    task: Task,
    harnessId: string,
    modelId: string | undefined,
    tokens: TurnTokens,
  ): void {
    const current = this.journal.get(task.id);
    if (current) this.journal.save({ ...current, tokens: (current.tokens ?? 0) + tokens.total });
    this.usage.record({
      floorId: task.floorId,
      subject: this.journal.usageSubjectOf(current ?? task),
      tokens,
      warm: false,
      run: { harnessId, ...(modelId ? { modelId } : {}) },
      aside: true,
    });
  }
}
