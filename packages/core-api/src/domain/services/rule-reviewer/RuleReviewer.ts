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
  MAX_CHECKS_AT_ONCE,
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
  /** Starts with the first asking, so waiting for a turn takes none of it, and is the same for a second. */
  readonly deadline: () => Deadline;
  readonly turn: Turn;
};

/** A check's place among those asked at once: held from its first asking to its end. */
type Turn = { done?: () => void };

/** The checks of one task and its sub-tasks: how many are asked now, and who waits, in the order they came. */
type Line = { asking: number; readonly waiting: (() => void)[] };

/** The checks used in one run of a task, or in all of one that does not repeat. */
type Used = { readonly run: number | undefined; readonly count: number };

/** The one time limit of a check, however often it asks. */
type Deadline = { readonly ends: number; readonly passed: AbortSignal };

/** What a check that asks says of itself: who judged it, and which of the shared checks it was. */
type Judge = Required<Pick<PermissionReview, 'harnessId' | 'checks'>>;

/** One asking: its verdict, and whether the rules changed before it came. */
type Checked = { readonly verdict: RuleReviewVerdict; readonly stale: boolean };

/**
 * Checks a task's permission request against the rules written as sentences. It asks a model which of them the action
 * falls under and takes the strictest; a check that cannot be made says so and is never taken for "no rule applies".
 * "No rule applies" and "ask" hold only for the rules as they stand: when they change while the model is asked, it is
 * asked again. A block stands while its rule is in force.
 * The model reads the request's full text, never a part of it: a request without it, or with a longer one, is not asked
 * about, and "no rule applies" is not taken for one that had something hidden. A task and its sub-tasks share one budget
 * of checks, and a few of them are asked at once: the rest wait their turn, and identical ones share one asking.
 */
@Injectable()
export class RuleReviewer {
  private readonly tasks = new Map<string, TaskReviews>();
  /** The checks used, by root task. */
  private readonly used = new Map<string, Used>();
  private readonly lines = new Map<string, Line>();
  /** The askings under way, by what makes two checks the same. */
  private readonly flights = new Map<string, Promise<Checked>>();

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
  unjudged(task: Task, cause: ReviewFailureCause, last?: PermissionReview): RuleReviewVerdict {
    return this.namingUnchecked(task, this.gaveUp(cause, last));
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
    let timer: NodeJS.Timeout | undefined;
    let started: Deadline | undefined;
    const deadline = () => {
      if (started) return started;
      timer = setTimeout(() => late.abort(), REVIEW_TIMEOUT_MS);
      const ends = Date.parse(this.clock.now()) + REVIEW_TIMEOUT_MS;
      started = { ends, passed: late.signal };
      return started;
    };
    const asked: Asked = { task, request, row, signal, input, deadline, turn: {} };
    try {
      return this.namingUnchecked(task, await this.judged(asked));
    } finally {
      asked.turn.done?.();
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
    if (!first.stale || !this.holdsOnlyForItsRules(asked.task, first.verdict)) return first.verdict;
    const second = await this.underCurrentRules(asked);
    if (!second.stale || this.stillBlocks(asked.task, second.verdict)) return second.verdict;
    // Read as any verdict that may carry a check: an asking that leaves rules behind it always has one.
    const last: { readonly kind: string; readonly review?: PermissionReview } = second.verdict;
    return this.gaveUp('error', last.review);
  }

  /**
   * A block stands while the rule that caused it is in force, whatever else changes; "no rule applies", hidden or not,
   * and "ask" hold only for the rules they were given under.
   */
  private holdsOnlyForItsRules(task: Task, verdict: RuleReviewVerdict): boolean {
    if (verdict.kind === 'block') return !this.stillBlocks(task, verdict);
    if (verdict.kind === 'failed') {
      const { cause } = verdict.review;
      return cause === 'hidden' || cause === 'invisible' || cause === 'unclear';
    }
    return verdict.kind === 'none' || verdict.kind === 'ask';
  }

  /** A block by a rule that still applies to the task, reads the same and still blocks. */
  private stillBlocks(task: Task, verdict: RuleReviewVerdict): boolean {
    if (verdict.kind !== 'block') return false;
    const { id, text } = verdict.rule;
    return this.rulesService
      .sentenceRulesFor(task)
      .some((rule) => rule.id === id && rule.text === text && rule.outcome === 'block');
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
    const asking = async (): Promise<Checked> => {
      if (!asked.turn.done) {
        asked.turn.done = await this.turnFor(this.rootOf(task), asked.signal);
        if (!asked.turn.done) return settled(this.failed('cancelled', 0));
        // The rules may have changed while it waited: what is asked is read again.
        if (this.rulesService.version !== version) return this.underCurrentRules(asked);
      }
      const root = this.rootOf(task);
      const { run, count: used } = this.usedBy(root);
      if (used >= TASK_REVIEW_BUDGET) {
        // The run is noted with no check left too, so that a later one starts the count again.
        this.used.set(root, { run, count: used });
        return settled(this.spentOut(used));
      }
      this.used.set(root, { run, count: used + 1 });
      const judge = { harnessId, checks: { used: used + 1, limit: TASK_REVIEW_BUDGET } };
      const verdict = await this.ask(asked, action, rules, judge);
      // Rules that changed while the model was asked leave its decision behind them.
      const stale = this.rulesService.version !== version;
      if (stale || key === undefined || verdict.kind === 'off' || verdict.kind === 'failed')
        return { verdict, stale };
      reviews.decisions.set(key, verdict);
      return { verdict, stale };
    };
    return key === undefined ? asking() : this.shared(key, asked, asking);
  }

  /**
   * The checks of the run a root task is in. Only another run starts the count again: a schedule stopped, or set again,
   * is at no run until its first one starts.
   */
  private usedBy(root: string): Used {
    const run = this.journal.get(root)?.repeat?.runs;
    const spent = this.used.get(root);
    if (run === undefined) return { run: spent?.run, count: spent?.count ?? 0 };
    const later = run > 0 && run !== spent?.run;
    return { run, count: later ? 0 : (spent?.count ?? 0) };
  }

  /**
   * One asking for the identical requests made together: the rest wait for the first and share what it comes to, at no
   * cost of their own. A first that is stopped leaves the next to ask.
   */
  private async shared(
    key: string,
    asked: Asked,
    asking: () => Promise<Checked>,
  ): Promise<Checked> {
    const flight = this.flights.get(key);
    if (!flight) {
      const first = asking();
      this.flights.set(key, first);
      try {
        return await first;
      } finally {
        this.flights.delete(key);
      }
    }
    // A turn kept while waiting could be the one the first is waiting for.
    asked.turn.done?.();
    delete asked.turn.done;
    const theirs = await this.unlessStopped(flight, asked.signal);
    if (!theirs) return { verdict: this.failed('cancelled', 0), stale: false };
    const { verdict, stale } = theirs;
    if (verdict.kind === 'off') return theirs;
    if (verdict.kind !== 'failed') return { verdict: this.again(verdict), stale };
    if (verdict.review.cause === 'cancelled') return this.underCurrentRules(asked);
    const { tokens: _tokens, checks: _checks, ...review } = verdict.review;
    return { verdict: { kind: 'failed', review: { ...review, ms: 0 } }, stale };
  }

  /** What an asking comes to; nothing once `signal` is aborted. */
  private unlessStopped<T>(asking: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const stop = () => resolve(undefined);
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
      void asking.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
    });
  }

  /**
   * A turn to ask, among the few of a root task at once, and how to give it up; none for a check stopped before its turn
   * came, which leaves the line. A stop, a close and a restart abort the signal of every check they end.
   */
  private turnFor(root: string, signal: AbortSignal): Promise<(() => void) | undefined> {
    if (signal.aborted) return Promise.resolve(undefined);
    const line = this.lines.get(root) ?? { asking: 0, waiting: [] };
    this.lines.set(root, line);
    const done = () => {
      const next = line.waiting.shift();
      if (next) return next();
      line.asking -= 1;
      if (line.asking === 0) this.lines.delete(root);
    };
    if (line.asking < MAX_CHECKS_AT_ONCE) {
      line.asking += 1;
      return Promise.resolve(done);
    }
    return new Promise((resolve) => {
      const leave = () => {
        line.waiting.splice(line.waiting.indexOf(take), 1);
        resolve(undefined);
      };
      const take = () => {
        signal.removeEventListener('abort', leave);
        resolve(done);
      };
      signal.addEventListener('abort', leave, { once: true });
      line.waiting.push(take);
    });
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

  /** A decision used again: nothing was asked, so it cost nothing. */
  private again(decision: Decision): Decision {
    const { tokens: _tokens, checks: _checks, ...review } = decision.review;
    return { ...decision, review: { ...review, ms: 0, cached: true } };
  }

  private async ask(
    { task, request, row, signal, deadline: startDeadline }: Asked,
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
    const deadline = startDeadline();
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
      if (said.unclear && verdict !== 'block' && (verdict === 'none' || blocks)) {
        const mayApply = said.cited.map((cited) => cited.sentence);
        return failed('unclear', { ...cost, ...(mayApply.length > 0 ? { mayApply } : {}) });
      }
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

  /** A check left without a verdict after asking: it still says what was asked, and how long that took. */
  private gaveUp(cause: ReviewFailureCause, last?: PermissionReview): RuleReviewVerdict {
    const { harnessId, model, ms = 0, cached } = last ?? {};
    return {
      kind: 'failed',
      review: {
        verdict: 'failed',
        cause,
        ms,
        ...(harnessId === undefined ? {} : { harnessId }),
        ...(model === undefined ? {} : { model }),
        ...(cached ? { cached } : {}),
      },
    };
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
