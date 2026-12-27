import type { ActionKind } from '@cubo/contract/kernel/Autonomy';
import type { PermissionReview, ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import type { Rule } from '../../models/Rule';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ReviewRule, RuleReviewing } from '../../models/RuleReviewing';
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

/** What a task's checks have used and decided, held while the office runs. */
type TaskReviews = {
  rulesVersion: number;
  checks: number;
  readonly decisions: Map<string, Decision>;
};

/** One asking: its verdict, and whether the rules changed before it came. */
type Checked = { readonly verdict: RuleReviewVerdict; readonly stale: boolean };

/** How strict a decision is: of two for the same request, the stricter is kept. */
const STRICTNESS: Readonly<Record<Decision['kind'], number>> = { none: 0, ask: 1, block: 2 };

/**
 * Checks a task's permission request against the rules written as sentences. It asks a model which of them the action
 * falls under and takes the strictest; a check that cannot be made says so and is never taken for "no rule applies".
 * "No rule applies" and "ask" hold only for the rules as they stand: when they change while the model is asked, it is
 * asked again. A block stands.
 * Checks of one task may run at once: each asks and counts against the task's budget on its own.
 */
@Injectable()
export class RuleReviewer {
  private readonly tasks = new Map<string, TaskReviews>();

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
  ) {}

  async check(
    task: Task,
    request: PermissionRequest,
    row: ActionKind | 'plan',
    signal: AbortSignal,
  ): Promise<RuleReviewVerdict> {
    if (row === 'plan' || request.question || UNREVIEWED_ROWS.includes(row)) return { kind: 'off' };
    const first = await this.underCurrentRules(task, request, row, signal);
    const { kind } = first.verdict;
    if (!first.stale || (kind !== 'none' && kind !== 'ask')) return first.verdict;
    const second = await this.underCurrentRules(task, request, row, signal);
    return second.stale ? this.failed('error', 0) : second.verdict;
  }

  /** Lets go of a task's decisions and budget, once it has ended. */
  forget(taskId: string): void {
    this.tasks.delete(taskId);
  }

  private async underCurrentRules(
    task: Task,
    request: PermissionRequest,
    row: ActionKind,
    signal: AbortSignal,
  ): Promise<Checked> {
    const settled = (verdict: RuleReviewVerdict) => ({ verdict, stale: false });
    const rules = this.rulesService.sentenceRulesFor(task);
    if (rules.length === 0) return settled({ kind: 'off' });
    const version = this.rulesService.version;
    const reviews = this.reviewsOf(task.id, version);
    const text = this.reviewing.cacheKey(task.id, request, row, version);
    const key = REUSE_DECISIONS && text !== undefined ? this.digest.digest(text) : undefined;
    const known = key === undefined ? undefined : reviews.decisions.get(key);
    if (known) return settled(this.again(known));
    if (reviews.checks >= TASK_REVIEW_BUDGET) return settled(this.failed('budget', 0));
    reviews.checks += 1;
    const verdict = await this.ask(task, request, row, rules, signal);
    // Rules that changed while the model was asked leave its decision behind them.
    const stale = this.rulesService.version !== version;
    if (stale || key === undefined || verdict.kind === 'off' || verdict.kind === 'failed')
      return { verdict, stale };
    return { verdict: this.keep(reviews, key, verdict), stale };
  }

  private reviewsOf(taskId: string, rulesVersion: number): TaskReviews {
    const reviews = this.tasks.get(taskId) ?? { rulesVersion, checks: 0, decisions: new Map() };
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

  /** An earlier decision given for a check that did ask: with that check's model, time and tokens. */
  private paidBy(earlier: Decision, asked: Decision): Decision {
    const { model: _model, ms: _ms, tokens: _tokens, ...said } = earlier.review;
    const { model, ms, tokens } = asked.review;
    return {
      ...earlier,
      review: { ...said, ms, ...(model ? { model } : {}), ...(tokens ? { tokens } : {}) },
    };
  }

  /** A decision used again: nothing was asked, so it cost nothing. */
  private again(decision: Decision): Decision {
    const { tokens: _tokens, ...review } = decision.review;
    return { ...decision, review: { ...review, ms: 0, cached: true } };
  }

  private async ask(
    task: Task,
    request: PermissionRequest,
    row: ActionKind,
    rules: readonly Rule[],
    signal: AbortSignal,
  ): Promise<RuleReviewVerdict> {
    const aliased = this.reviewing.aliased(rules);
    const harnessId = this.settings.current().officeHarnessId;
    const asked = Date.parse(this.clock.now());
    const elapsed = () => Date.parse(this.clock.now()) - asked;
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), REVIEW_TIMEOUT_MS);
    const limit = AbortSignal.any([signal, late.signal]);
    try {
      const [answer, failure] = await this.oracle.askMeasured({
        kind: 'rule-review',
        instruction: this.reviewing.prompt({
          rules: aliased,
          title: request.title,
          toolKind: request.toolKind,
          row,
          detail: request.detail,
          paths: request.paths,
          nonce: this.ids.newId('review'),
        }),
        harnessId,
        scratchOnly: true,
        tier: REVIEW_TIER,
        askingMode: true,
        timeoutMs: REVIEW_TIMEOUT_MS,
        signal,
      });
      if (failure) return this.failed(this.causeOf(failure), elapsed());
      const { text, tokens, modelId } = answer;
      if (tokens) this.spent(task, harnessId, modelId, tokens);
      const cost = {
        ...(modelId ? { model: modelId } : {}),
        ms: elapsed(),
        ...(tokens ? { tokens: this.sentAndReceived(tokens) } : {}),
      };
      const verdict = await this.decided(text, aliased, rules, request, cost, limit);
      if (!signal.aborted) return verdict;
      return { kind: 'failed', review: { verdict: 'failed', cause: 'cancelled', ...cost } };
    } catch {
      return this.failed('error', elapsed());
    } finally {
      clearTimeout(timer);
    }
  }

  private async decided(
    reply: string,
    aliased: readonly ReviewRule[],
    rules: readonly Rule[],
    request: PermissionRequest,
    cost: Pick<PermissionReview, 'model' | 'ms' | 'tokens'>,
    limit: AbortSignal,
  ): Promise<RuleReviewVerdict> {
    const [answer, unreadable] = this.reviewing.answer(reply, aliased);
    if (unreadable)
      return { kind: 'failed', review: { verdict: 'failed', cause: 'unreadable', ...cost } };
    const verdict = this.reviewing.verdict(answer.cited);
    const secrets = await this.secretsWithin(limit);
    // With the office's secrets unknown they cannot be hidden, so none of the reason is kept.
    const shown = secrets
      ? this.reviewing.reasonShown(answer.reason, this.reviewing.sentAction(request), secrets)
      : { reasonWithheld: true as const };
    const review = { verdict, ...shown, ...cost };
    if (verdict === 'none') return { kind: verdict, review };
    const { ruleId } = answer.cited.find((cited) => cited.outcome === verdict)!;
    return { kind: verdict, rule: rules.find((rule) => rule.id === ruleId)!, review };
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
