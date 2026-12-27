import type { EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventTriggerProposalsRepository } from '../../../repositories/event-trigger-proposals-repository/EventTriggerProposalsRepository';
import { EventProposalNotFoundFailure } from '../../models/EventProposalNotFoundFailure';
import type { EventProposalState, EventTriggerProposal } from '../../models/EventTriggerProposal';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import type { RepeatInput } from '../../models/Repeat';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { TaskRepeat } from '../../models/TaskRepeat';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesService } from '../event-sources-service/EventSourcesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../task-repeats/TaskRepeats';

/** How many decided proposals the office keeps, newest first, beside the pending ones. */
export const DECIDED_PROPOSALS_KEPT = 20;

/** What the agent's schedule call asked for. */
export type AgentSchedule = {
  readonly instruction: string;
  readonly everySeconds: number;
  readonly check?: string;
  /** The source whose events it would like its automation to start on. */
  readonly eventSourceId?: string;
};

/** What the office did with it: the repeat is set, and what waits for the user. */
export type AgentScheduled = {
  readonly task: Task;
  readonly waiting: { readonly trigger: boolean; readonly change: boolean };
};

/**
 * What agents propose for an automation that starts on events, and the one way it takes effect. An agent that asks for a
 * trigger gets its repeat without it, and an agent that changes what an automation that starts on events does gets
 * everything but the change: each is a proposal waiting for the user. No desk question, run mode, standing rule, floor
 * director or agent message decides it. Only `approve` and `decline` do, and they are called only from the route that needs the
 * paired console's key, where the user also chooses the event types.
 */
@Injectable()
export class EventTriggerProposals {
  constructor(
    private readonly proposals: EventTriggerProposalsRepository,
    private readonly repeats: TaskRepeats,
    private readonly sources: EventSourcesService,
    private readonly journal: TaskJournal,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** Whether the call would change what an automation that starts on events does, which only the user may do. */
  waitsForUser(taskId: string, input: Pick<AgentSchedule, 'instruction' | 'check'>): boolean {
    const repeat = this.journal.get(taskId)?.repeat;
    return (
      !!repeat?.onEvent &&
      (input.instruction.trim() !== repeat.instruction ||
        (input.check?.trim() || undefined) !== repeat.check)
    );
  }

  /**
   * An agent's call to repeat its task. It always sets the repeat, as a person may; but an event trigger, or a change to
   * what an automation that starts on events does, is only proposed: the old stays until the user approves.
   */
  async fromAgent(taskId: string, input: AgentSchedule): Promise<Result<AgentScheduled, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const sourceId = input.eventSourceId?.trim() || undefined;
    if (sourceId && !(await this.sources.exists(sourceId)))
      return Fail(new InvalidRepeatFailure('That event source does not exist.'));
    const change = this.waitsForUser(taskId, input);
    const current = task.repeat;
    const [scheduled, failure] = this.repeats.schedule(
      taskId,
      change && current
        ? this.inputOf(current, { everySeconds: input.everySeconds })
        : {
            instruction: input.instruction,
            everySeconds: input.everySeconds,
            ...(input.check ? { check: input.check } : {}),
          },
    );
    if (failure) return Fail(failure);
    const trigger = sourceId !== undefined && current?.onEvent?.sourceId !== sourceId;
    if (trigger) {
      const [, kept] = await this.keep(taskId, 'trigger', {
        sourceId,
        instruction: input.instruction.trim(),
      });
      if (kept) return Fail(this.notKept(kept));
    }
    if (change) {
      const [, kept] = await this.keep(taskId, 'change', {
        instruction: input.instruction.trim(),
        everySeconds: input.everySeconds,
        ...(input.check?.trim() ? { check: input.check.trim() } : {}),
      });
      if (kept) return Fail(this.notKept(kept));
    }
    if (trigger || change) this.events.publish({ type: 'office.changed' });
    return Ok({ task: scheduled, waiting: { trigger, change } });
  }

  /** What waits for the user, oldest first; one whose automation is gone is left out. */
  async pending(): Promise<Result<readonly EventTriggerProposalView[], StorageFailure>> {
    const [all, failure] = await this.proposals.list();
    if (failure) return Fail(failure);
    return Ok(
      all
        .filter(
          (proposal) => proposal.state === 'pending' && this.journal.get(proposal.taskId)?.repeat,
        )
        .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
        .map(({ state: _state, decidedAt: _decided, by: _by, ...view }) => view),
    );
  }

  /**
   * The user's yes, from the paired console. A trigger starts the automation on the source's events, of the types the user
   * chose; a change gives the automation what the agent asked for. It stays pending when it cannot be applied.
   */
  async approve(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, EventProposalNotFoundFailure | InvalidRepeatFailure | Failure>> {
    const [proposal, failure] = await this.waiting(proposalId);
    if (failure) return Fail(failure);
    const repeat = this.journal.get(proposal.taskId)?.repeat;
    if (!repeat) return Fail(new InvalidRepeatFailure('This task does not repeat any more.'));
    const asked = this.applied(repeat, proposal, types);
    if (!asked)
      return Fail(new InvalidRepeatFailure('This proposal does not say what to start on.'));
    const [, editFailure] = this.repeats.edit(proposal.taskId, asked);
    if (editFailure) return Fail(editFailure);
    return this.decide(proposal, 'approved');
  }

  /** The user's no: the automation stays as it is. */
  async decline(
    proposalId: string,
  ): Promise<Result<void, EventProposalNotFoundFailure | StorageFailure>> {
    const [proposal, failure] = await this.waiting(proposalId);
    if (failure) return Fail(failure);
    return this.decide(proposal, 'declined');
  }

  private applied(
    repeat: TaskRepeat,
    proposal: EventTriggerProposal,
    types: readonly string[],
  ): RepeatInput | undefined {
    if (proposal.kind === 'trigger') {
      return proposal.sourceId
        ? this.inputOf(repeat, { onEvent: { sourceId: proposal.sourceId, types } })
        : undefined;
    }
    const { check: _old, ...kept } = this.inputOf(repeat, {});
    return {
      ...kept,
      instruction: proposal.instruction,
      everySeconds: proposal.everySeconds ?? repeat.everySeconds,
      ...(proposal.check ? { check: proposal.check } : {}),
    };
  }

  private inputOf(repeat: TaskRepeat, over: Partial<RepeatInput>): RepeatInput {
    return {
      instruction: repeat.instruction,
      everySeconds: repeat.everySeconds,
      ...(repeat.check ? { check: repeat.check } : {}),
      ...(repeat.trigger ? { trigger: repeat.trigger } : {}),
      ...(repeat.hours ? { hours: repeat.hours } : {}),
      ...(repeat.onEvent ? { onEvent: repeat.onEvent } : {}),
      ...over,
    };
  }

  private async waiting(
    proposalId: string,
  ): Promise<Result<EventTriggerProposal, EventProposalNotFoundFailure | StorageFailure>> {
    const [proposal, failure] = await this.proposals.get(proposalId);
    if (failure) return Fail(failure);
    return proposal?.state === 'pending'
      ? Ok(proposal)
      : Fail(new EventProposalNotFoundFailure(proposalId));
  }

  private async decide(
    proposal: EventTriggerProposal,
    state: Exclude<EventProposalState, 'pending'>,
  ): Promise<Result<void, StorageFailure>> {
    const [, failure] = await this.proposals.save({
      ...proposal,
      state,
      decidedAt: this.clock.now(),
      by: 'console-session',
    });
    if (failure) return Fail(failure);
    await this.trim();
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** Keeps a proposal pending for the task; a pending one of the same kind before it is dropped. */
  private async keep(
    taskId: string,
    kind: EventTriggerProposal['kind'],
    what: Pick<EventTriggerProposal, 'sourceId' | 'instruction' | 'check' | 'everySeconds'>,
  ): Promise<Result<void, StorageFailure>> {
    const [all, failure] = await this.proposals.list();
    if (failure) return Fail(failure);
    for (const old of all.filter(
      (one) => one.taskId === taskId && one.kind === kind && one.state === 'pending',
    )) {
      const [, removeFailure] = await this.proposals.remove(old.id);
      if (removeFailure) return Fail(removeFailure);
    }
    return this.proposals.save({
      ...what,
      id: this.ids.newId('event-proposal'),
      taskId,
      kind,
      state: 'pending',
      requestedAt: this.clock.now(),
    });
  }

  private async trim(): Promise<void> {
    const [all] = await this.proposals.list();
    const decided = (all ?? [])
      .filter((one) => one.state !== 'pending')
      .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''));
    for (const old of decided.slice(DECIDED_PROPOSALS_KEPT)) await this.proposals.remove(old.id);
  }

  private notKept(failure: StorageFailure): InvalidRepeatFailure {
    return new InvalidRepeatFailure(
      `The repeat is set, but what waits for the user could not be kept (${failure.constructor.name}): ask again.`,
    );
  }
}
