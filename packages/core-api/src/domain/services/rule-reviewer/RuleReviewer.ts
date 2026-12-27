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

/** How strict a decision is: of two for the same request, the stricter is kept. */
const STRICTNESS: Readonly<Record<Decision['kind'], number>> = { none: 0, ask: 1, block: 2 };

/**
 * Checks a task's permission request against the rules written as sentences. It asks a model which of them the action
 * falls under and takes the strictest; a check that cannot be made says so and is never taken for "no rule applies".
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
    const rules = this.rulesService.sentenceRulesFor(task);
    if (rules.length === 0) return { kind: 'off' };
    const version = this.rulesService.version;
    const reviews = this.reviewsOf(task.id, version);
    const text = this.reviewing.cacheKey(task.id, request, row, version);
    const key = REUSE_DECISIONS && text !== undefined ? this.digest.digest(text) : undefined;
    const known = key === undefined ? undefined : reviews.decisions.get(key);
    if (known) return this.again(known);
    if (reviews.checks >= TASK_REVIEW_BUDGET) return this.failed('budget', 0);
    reviews.checks += 1;
    const verdict = await this.ask(task, request, row, rules, signal);
    // Rules that changed while the model was asked leave its decision behind them.
    if (key !== undefined && verdict.kind !== 'off' && verdict.kind !== 'failed') {
      if (this.rulesService.version === version) this.keep(reviews, key, verdict);
    }
    return verdict;
  }

  /** Lets go of a task's decisions and budget, once it has ended. */
  forget(taskId: string): void {
    this.tasks.delete(taskId);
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

  private keep(reviews: TaskReviews, key: string, decision: Decision): void {
    const known = reviews.decisions.get(key);
    if (known && STRICTNESS[known.kind] >= STRICTNESS[decision.kind]) return;
    reviews.decisions.set(key, decision);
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
      return await this.decided(text, aliased, rules, request, cost);
    } catch {
      return this.failed('error', elapsed());
    }
  }

  private async decided(
    reply: string,
    aliased: readonly ReviewRule[],
    rules: readonly Rule[],
    request: PermissionRequest,
    cost: Pick<PermissionReview, 'model' | 'ms' | 'tokens'>,
  ): Promise<RuleReviewVerdict> {
    const [answer, unreadable] = this.reviewing.answer(reply, aliased);
    if (unreadable)
      return { kind: 'failed', review: { verdict: 'failed', cause: 'unreadable', ...cost } };
    const verdict = this.reviewing.verdict(answer.cited);
    const [secrets, unread] = await this.officeSecrets.list();
    // With the office's secrets unknown they cannot be hidden, so none of the reason is kept.
    const shown = unread
      ? { reasonWithheld: true as const }
      : this.reviewing.reasonShown(
          answer.reason,
          this.reviewing.sentDetail(request.detail),
          secrets,
        );
    const review = { verdict, ...shown, ...cost };
    if (verdict === 'none') return { kind: verdict, review };
    const { ruleId } = answer.cited.find((cited) => cited.outcome === verdict)!;
    return { kind: verdict, rule: rules.find((rule) => rule.id === ruleId)!, review };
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
