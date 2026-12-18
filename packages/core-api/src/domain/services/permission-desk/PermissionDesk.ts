import type { ActionKind, AutonomyLevel } from '@cubo/contract/kernel/Autonomy';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { NoPendingPermissionFailure } from '../../models/NoPendingPermissionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type PermissionDecision,
  PermissionPolicy,
  type TaskAutonomy,
} from '../../models/PermissionPolicy';
import type { PermissionRequest, Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ActingLog } from '../acting-log/ActingLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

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
  broken(task: Task, request: PermissionRequest): Promise<{ readonly title: string } | undefined>;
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
  ) {}

  async ask(
    taskId: string,
    request: Omit<PermissionRequest, 'requestedAt'>,
  ): Promise<PermissionDecision> {
    const task = this.journal.get(taskId);
    if (!task) {
      return CANCELLED;
    }
    const full: PermissionRequest = { ...request, requestedAt: this.clock.now() };
    // A question is the user's to answer: no limit, ability or dial applies to it.
    if (full.question) return this.wait(task, full, 'shape');
    const limit = await this.limits.broken(task, full);
    if (limit) {
      this.journal.addEntry(taskId, {
        kind: 'permission',
        title: full.title,
        outcome: 'auto-denied',
        rule: limit.title,
      });
      return this.refusalOf(full);
    }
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
    const standing = await this.limits.allowed(task, full);
    const dial = this.permissionPolicy.dialDecision(
      standing ? ALLOW_ALL : this.permissionPolicy.autonomyOf(task),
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
      return Promise.resolve(dial.decision);
    }
    return this.wait(task, full, dial.kind);
  }

  private wait(
    task: Task,
    request: PermissionRequest,
    kind: ActionKind | 'plan',
  ): Promise<PermissionDecision> {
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

  answer(
    taskId: string,
    optionId: string,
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
    });
    const [settled] = this.taskLifecycle.permissionSettled(
      this.journal.get(taskId)!,
      this.clock.now(),
    );
    this.journal.save(settled!);
    if (outcome === 'allowed' && !pending.request.question)
      this.tellGoneAhead(settled!, pending.kind, 'ask', pending.request);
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

  /** Refuses once where the request offers it, else for good; with no refusal on offer, the request is cancelled. */
  private refusalOf(request: PermissionRequest): PermissionDecision {
    const option =
      request.options.find((o) => o.kind === 'reject_once') ??
      request.options.find((o) => o.kind === 'reject_always');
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
