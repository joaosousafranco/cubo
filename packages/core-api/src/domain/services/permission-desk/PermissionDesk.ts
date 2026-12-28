import type { ActionKind, AutonomyLevel } from '@cubo/contract/kernel/Autonomy';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { LimitRefusedFailure } from '../../models/LimitRefusedFailure';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../models/OfficeAddresses';
import { OfficeAddressRefusedFailure } from '../../models/OfficeAddressRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type PermissionDecision,
  PermissionPolicy,
  type TaskAutonomy,
} from '../../models/PermissionPolicy';
import type { ReviewInput } from '../../models/ReviewInput';
import type {
  CommandWords,
  PermissionOption,
  PermissionOptionKind,
  PermissionRequest,
  Task,
} from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { TERMINAL_TITLE_MAX } from '../../models/Terminal';
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingLog } from '../acting-log/ActingLog';
import { FloorLead } from '../floor-lead/FloorLead';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** The office answers every request once and keeps the trust itself: only these answers are shown or sent. */
const ONCE_KINDS: readonly PermissionOptionKind[] = ['allow_once', 'reject_once'];
const NO_ONCE_ANSWER = 'The agent offered no one-time answer.';
const CANCELLED: PermissionDecision = { outcome: 'cancelled' };

type Waiting = {
  readonly request: PermissionRequest;
  readonly kind: ActionKind | 'plan';
  readonly resolve: (decision: PermissionDecision) => void;
};

/** An action that went ahead: on its own (go), on its own and told (tell), or because you allowed it (ask). */
export type GoneAhead = {
  readonly task: Task;
  readonly kind: ActionKind | 'plan';
  readonly level: AutonomyLevel;
  readonly title: string;
  readonly detail?: string;
};

/** Knows the limits a task may not break: the one a request breaks, if any. */
export type LimitKeeper = {
  broken(
    task: Task,
    request: PermissionRequest & CommandWords,
  ): Promise<{ readonly title: string } | undefined>;
  /** A request you allowed for good: it goes ahead without asking, after limits and abilities. */
  allowed(task: Task, request: PermissionRequest): Promise<{ readonly title: string } | undefined>;
};

/** Hears what went ahead, to tell you and to log what was done as you. */
export type PermissionWatcher = { goneAhead(action: GoneAhead): void };

/**
 * Answers what agents ask to do: the floor's limits, the agent type's abilities and the task's dial decide what goes ahead on
 * its own, and the rest waits for the user. What went ahead is told to the acting log.
 */
@Injectable()
export class PermissionDesk {
  private readonly waiting = new Map<string, Waiting>();

  constructor(
    private readonly journal: TaskJournal,
    private readonly clock: Clock,
    /** The agent types, for what their people may not do. */
    private readonly agentTypes: AgentTypesRepository,
    private readonly watcher: ActingLog,
    private readonly limits: RulesService,
    private readonly permissionPolicy: PermissionPolicy,
    private readonly taskLifecycle: TaskLifecycle,
    /** Approving a plan approves the task's intended change to the floor's spec. */
    private readonly specChanges: SpecChangeService,
    private readonly office: OfficeAddresses,
    @Inject(forwardRef(() => FloorLead)) private readonly lead: FloorLead,
  ) {}

  /**
   * `_reviewInput` is the request's full text, for the rule reviewer alone, which the desk does not ask yet. It is kept
   * off the request so that nothing that stores, shows or tells a request can carry it.
   */
  async ask(
    taskId: string,
    request: Omit<PermissionRequest, 'requestedAt'> & CommandWords,
    _reviewInput?: ReviewInput,
  ): Promise<PermissionDecision> {
    const task = this.journal.get(taskId);
    if (!task) {
      return CANCELLED;
    }
    // What the limits match against goes no further than them: not to the console, the journal or the director.
    const { command, commandContext, commandLabel, otherShell, caretless, ...asked } = request;
    const full: PermissionRequest = {
      ...asked,
      options: request.options.filter((o) => ONCE_KINDS.includes(o.kind)),
      requestedAt: this.clock.now(),
    };
    // With no once-answer left, nobody could answer it: it is refused, like when nobody can answer at all.
    if (request.options.length > 0 && full.options.length === 0) {
      this.journal.addEntry(taskId, {
        kind: 'permission',
        title: full.title,
        outcome: 'auto-denied',
        rule: NO_ONCE_ANSWER,
      });
      return CANCELLED;
    }
    // An automation that starts on events, and what comes of it, runs careful: only the user answers, no director.
    const pin = this.permissionPolicy.pinOf(task, (id) => this.journal.get(id));
    // A question is the user's to answer: no limit, ability or dial applies to it. One asked inside the session goes to
    // the floor's director as well, without keeping it waiting any longer, unless the task is pinned to careful mode
    // (an event trigger's): then only the user answers.
    if (full.question) {
      const waiting = this.wait(task, full, 'shape');
      if (!full.access && task.status !== 'starting' && pin === 'free')
        void this.askDirector(task, full);
      return waiting;
    }
    if (this.reachesOffice(full, caretless)) {
      this.noteRefused(taskId, full.title, OFFICE_ADDRESS_REFUSAL);
      return this.refusalOf(full);
    }
    const words = { command, commandContext, commandLabel, otherShell, caretless };
    const limit = await this.limitOn(task, full, words);
    if (limit) return { ...this.refusalOf(full), limit };
    const [agentType] = await this.agentTypes.get(task.agentTypeId);
    const refusal = agentType ? this.permissionPolicy.abilityRefusal(agentType, full) : undefined;
    if (refusal) {
      this.journal.addEntry(taskId, {
        kind: 'permission',
        title: full.title,
        outcome: 'auto-denied',
      });
      return refusal;
    }
    const found = await this.limits.allowed(task, full);
    // Pinned careful, a standing rule covers reads only.
    const standing = found && this.permissionPolicy.standingCovers(pin, full) ? found : undefined;
    const dial = this.permissionPolicy.dialDecision(
      standing ? ALLOW_ALL : this.permissionPolicy.autonomyOf(task, pin),
      full,
    );
    if (dial.decision?.outcome === 'selected') {
      const optionId = dial.decision.optionId;
      const option = full.options.find((o) => o.id === optionId);
      this.journal.addEntry(taskId, {
        kind: 'permission',
        title: full.title,
        outcome: 'auto-allowed',
        optionName: option!.name,
        ...(standing ? { rule: standing.title } : {}),
      });
      this.tellGoneAhead(task, dial.kind, dial.level, full);
      // A standing rule reads every request on an open dial: whether it approves a plan is the task's own dial's call.
      if (this.isPlan(task, full)) await this.approvePlan(task);
      return dial.decision;
    }
    return this.wait(task, full, dial.kind);
  }

  /**
   * Whether a command a harness starts without asking may start: one that names the office may not, nor one that breaks
   * a limit of its floor or agent type, as they are now. Nothing else is decided here, so nobody is asked. A refusal is
   * noted under a title cut as a tab's is; the checks read the whole command.
   */
  async checkCommand(
    taskId: string,
    asked: { readonly title: string } & CommandWords,
  ): Promise<
    Result<void, LimitRefusedFailure | OfficeAddressRefusedFailure | TaskNotFoundFailure>
  > {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const { title, ...words } = asked;
    const request: PermissionRequest = {
      id: '',
      title,
      toolKind: 'execute',
      options: [],
      requestedAt: this.clock.now(),
    };
    const noted = title.slice(0, TERMINAL_TITLE_MAX);
    if (this.reachesOffice(request, words.caretless)) {
      this.noteRefused(taskId, noted, OFFICE_ADDRESS_REFUSAL);
      return Fail(new OfficeAddressRefusedFailure());
    }
    const limit = await this.limitOn(task, request, words, noted);
    return limit ? Fail(new LimitRefusedFailure(limit)) : Ok(undefined);
  }

  /** The title of the limit a request breaks, if any, noted in the task as refused. */
  private async limitOn(
    task: Task,
    request: PermissionRequest,
    words: CommandWords,
    noted: string = request.title,
  ): Promise<string | undefined> {
    const limit = await this.limits.broken(task, { ...request, ...words });
    if (!limit) return undefined;
    this.noteRefused(task.id, noted, limit.title);
    return limit.title;
  }

  /** Notes in the task a request the office refused on its own, and why. */
  private noteRefused(taskId: string, title: string, rule: string): void {
    this.journal.addEntry(taskId, { kind: 'permission', title, outcome: 'auto-denied', rule });
  }

  /**
   * Whether a fetch or a command names the office's own address. This is a nudge, not a barrier: it reads the words of the
   * request, so a command that builds the address another way, or a harness that follows a redirect to it, gets through.
   * The office's own browser and HTTP tools check at the protocol level; this only keeps an honest agent off it.
   */
  private reachesOffice(
    { toolKind, title, detail }: PermissionRequest,
    caretless: readonly string[] = [],
  ): boolean {
    return (
      (toolKind === 'fetch' || toolKind === 'execute') &&
      this.office.named([title, detail ?? '', ...caretless].join('\n'))
    );
  }

  private wait(
    task: Task,
    asked: PermissionRequest,
    kind: ActionKind | 'plan',
  ): Promise<PermissionDecision> {
    // Only a top-level task records an intended change, so only its plan shows one to approve.
    const topLevel = !task.parentTaskId && !task.desk;
    const request: PermissionRequest =
      kind === 'plan' && topLevel ? { ...asked, planApproval: true } : asked;
    const [waiting, failure] = this.taskLifecycle.permissionRequested(
      task,
      request,
      this.clock.now(),
    );
    if (failure) {
      return Promise.resolve(CANCELLED);
    }
    this.journal.save(waiting);
    return new Promise((resolve) => this.waiting.set(task.id, { request, kind, resolve }));
  }

  /** Whether a request asks to approve the task's plan, by the task's own dial. */
  private isPlan(task: Task, request: PermissionRequest): boolean {
    const { planFirst } = this.permissionPolicy.autonomyOf(task);
    return this.permissionPolicy.actionKindOf(request, planFirst) === 'plan';
  }

  /** The plan went ahead: its intended change is approved. The plan's approval never waits on or fails for it. */
  private async approvePlan(task: Task): Promise<void> {
    // The plan is done, so the task no longer shows its plan first: the harness goes back to the mode that asks.
    this.journal.save({ ...this.journal.get(task.id)!, planFirst: false });
    try {
      await this.specChanges.approved(task);
    } catch {
      // The plan stays approved; the change just shows as not approved.
    }
  }

  /**
   * The floor's director picks an option for a question that still waits, or recommends the one it leaned to. A question
   * the user answered first keeps the user's answer, and anything that goes wrong leaves the question to the user.
   */
  private async askDirector(task: Task, request: PermissionRequest): Promise<void> {
    try {
      if (!this.waitsFor(task.id, request)) return;
      const decision = await this.lead.answerMidTurn(task, request);
      if (!this.waitsFor(task.id, request)) return;
      // The task may have been pinned to careful mode while the director thought: then the answer is the user's alone.
      const current = this.journal.get(task.id);
      if (!current || this.permissionPolicy.pinOf(current, (id) => this.journal.get(id)) !== 'free')
        return;
      if (decision.kind === 'answered') {
        this.settle(task.id, decision.optionId, decision.by);
        return;
      }
      if (decision.recommendedOptionId)
        this.recommend(task.id, request, decision.recommendedOptionId);
    } catch {
      // The question just waits for the user.
    }
  }

  /** Whether this very request is the one the task waits on. */
  private waitsFor(taskId: string, request: PermissionRequest): boolean {
    const pending = this.waiting.get(taskId)?.request;
    return pending?.id === request.id && pending.requestedAt === request.requestedAt;
  }

  /** The waiting request shows the option the director leaned to as the recommended one, and no other. */
  private recommend(taskId: string, request: PermissionRequest, optionId: string): void {
    const pending = this.waiting.get(taskId)!;
    const recommended: PermissionRequest = {
      ...request,
      options: request.options.map((option) => this.recommendedIf(option, option.id === optionId)),
    };
    const [saved] = this.taskLifecycle.permissionRecommended(
      this.journal.get(taskId)!,
      recommended,
      this.clock.now(),
    );
    if (!saved) return;
    this.journal.save(saved);
    this.waiting.set(taskId, { ...pending, request: recommended });
  }

  private recommendedIf(option: PermissionOption, recommended: boolean): PermissionOption {
    const { recommended: _recommended, ...plain } = option;
    return recommended ? { ...plain, recommended: true } : plain;
  }

  answer(
    taskId: string,
    optionId: string,
  ): Result<void, NoPendingPermissionFailure | UnknownPermissionOptionFailure> {
    return this.settle(taskId, optionId);
  }

  /** Gives the waiting request its answer: the user's, or the floor director's when `answeredBy` names them. */
  private settle(
    taskId: string,
    optionId: string,
    answeredBy?: string,
  ): Result<void, NoPendingPermissionFailure | UnknownPermissionOptionFailure> {
    const pending = this.waiting.get(taskId);
    if (!pending) {
      return Fail(new NoPendingPermissionFailure(taskId));
    }
    const option = pending.request.options.find((o) => o.id === optionId);
    if (!option) {
      return Fail(new UnknownPermissionOptionFailure(optionId));
    }
    this.waiting.delete(taskId);
    const outcome = option.kind.startsWith('allow') ? 'allowed' : 'denied';
    this.journal.addEntry(taskId, {
      kind: 'permission',
      title: pending.request.title,
      outcome,
      optionName: option.name,
      ...(answeredBy ? { answeredBy } : {}),
    });
    const [settled] = this.taskLifecycle.permissionSettled(
      this.journal.get(taskId)!,
      this.clock.now(),
    );
    this.journal.save(settled!);
    if (outcome === 'allowed' && !pending.request.question)
      this.tellGoneAhead(settled!, pending.kind, 'ask', pending.request);
    if (outcome === 'allowed' && pending.kind === 'plan') void this.approvePlan(settled!);
    pending.resolve({ outcome: 'selected', optionId });
    return Ok(undefined);
  }

  private tellGoneAhead(
    task: Task,
    kind: ActionKind | 'plan',
    level: AutonomyLevel,
    request: PermissionRequest,
  ): void {
    this.watcher.goneAhead({
      task,
      kind,
      level,
      title: request.title,
      ...(request.detail ? { detail: request.detail } : {}),
    });
  }

  cancel(taskId: string): void {
    const pending = this.waiting.get(taskId);
    if (!pending) {
      return;
    }
    this.waiting.delete(taskId);
    this.journal.addEntry(taskId, {
      kind: 'permission',
      title: pending.request.title,
      outcome: 'cancelled',
    });
    pending.resolve(CANCELLED);
  }

  /** Refuses once where the request offers it; with no refusal on offer, the request is cancelled. */
  private refusalOf(request: PermissionRequest): PermissionDecision {
    const option = request.options.find((o) => o.kind === 'reject_once');
    return option ? { outcome: 'selected', optionId: option.id } : CANCELLED;
  }
}

/** The dial for a request you allowed for good: every row goes ahead. */
const ALLOW_ALL: TaskAutonomy = {
  levels: {
    read: 'go',
    edit: 'go',
    run: 'go',
    network: 'go',
    commit: 'go',
    pullRequest: 'go',
    outside: 'go',
    delete: 'go',
    schedule: 'go',
    shape: 'go',
  },
  planFirst: false,
};
