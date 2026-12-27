import { isDeepStrictEqual } from 'node:util';
import type { AutomationPlan, EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventTriggerProposalsRepository } from '../../../repositories/event-trigger-proposals-repository/EventTriggerProposalsRepository';
import { EventProposalNotFoundFailure } from '../../models/EventProposalNotFoundFailure';
import { EventProposalOutdatedFailure } from '../../models/EventProposalOutdatedFailure';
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

/** What the agent is told when its check holds what would not show: cleaned, it could run something else. */
export const HIDDEN_CHECK_REFUSAL =
  'The check command holds invisible or bidirectional characters. Write it again in plain characters, on lines that end with a line feed only.';

/** What the agent's schedule call asked for. */
export type AgentSchedule = {
  readonly instruction: string;
  readonly everySeconds: number;
  readonly check?: string;
  /** Whether the user allowed `check` for this call; a check nothing else holds for them is written only then. */
  readonly checkApproved?: boolean;
  /** The source whose events it would like its automation to start on. */
  readonly eventSourceId?: string;
};

/**
 * What of an automation that starts on events an agent may only propose: its words, its check and how often it runs.
 * `heldOf` alone reads it.
 */
type Held = Pick<AutomationPlan, 'instruction' | 'check' | 'everySeconds'>;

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
  /** Calls and decisions take turns, so none of them acts on what another is still changing. */
  private turn: Promise<unknown> = Promise.resolve();
  /** The tasks an agent's call found something waiting for, until the user decides: what comes next takes its place. */
  private readonly hadWaiting = new Set<string>();

  constructor(
    private readonly proposals: EventTriggerProposalsRepository,
    private readonly repeats: TaskRepeats,
    private readonly sources: EventSourcesService,
    private readonly journal: TaskJournal,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly texts: PlainTexts,
  ) {}

  /** Refuses a check that would not be read as it runs; asked before anybody is shown it. */
  readableCheck(check: string): Result<void, InvalidRepeatFailure> {
    return this.texts.hides(check.trim())
      ? Fail(new InvalidRepeatFailure(HIDDEN_CHECK_REFUSAL))
      : Ok(undefined);
  }

  /** Whether the call would change what an automation that starts on events does, which only the user may do. */
  waitsForUser(taskId: string, input: Held): boolean {
    const repeat = this.journal.get(taskId)?.repeat;
    if (!repeat?.onEvent) return false;
    const asked = { ...input, instruction: this.written(taskId, input.instruction) };
    return !isDeepStrictEqual(this.heldOf(asked), this.heldOf(repeat));
  }

  /**
   * An agent's call to repeat its task. It always sets the repeat, as a person may; but an event trigger, or a change to
   * what an automation that starts on events does, is only proposed: the old stays until the user approves.
   */
  fromAgent(taskId: string, input: AgentSchedule): Promise<Result<AgentScheduled, Failure>> {
    return this.inTurn(() => this.scheduled(taskId, input));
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
        .map(({ state: _state, decidedAt: _decided, by: _by, over: _over, ...view }) => view),
    );
  }

  /**
   * The user's yes, from the paired console. A trigger starts the automation on the source's events, of the types the user
   * chose; a change gives the automation what the proposal showed. It is refused, and stays pending, once the automation
   * differs from what the proposal was made over.
   */
  approve(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, EventProposalNotFoundFailure | EventProposalOutdatedFailure | Failure>> {
    return this.inTurn(() => this.approved(proposalId, types));
  }

  /** The user's no: the automation stays as it is. */
  decline(
    proposalId: string,
  ): Promise<Result<void, EventProposalNotFoundFailure | StorageFailure>> {
    return this.inTurn(async () => {
      const [proposal, failure] = await this.waiting(proposalId);
      if (failure) return Fail(failure);
      return this.decide(proposal, 'declined');
    });
  }

  /** Records that cannot be read are told of where the call writes what waits. */
  private async noteWaiting(taskId: string): Promise<void> {
    const [all] = await this.proposals.list();
    if (all?.some((one) => one.taskId === taskId && one.state === 'pending'))
      this.hadWaiting.add(taskId);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.turn.then(work);
    this.turn = done.catch(() => undefined);
    return done;
  }

  /**
   * An agent's instruction as the office keeps, shows, compares and runs it: without what would not show. The words the
   * automation already has, said back as they are, stay as they are: the user may have written them.
   */
  private written(taskId: string, instruction: string): string {
    const current = this.journal.get(taskId)?.repeat?.instruction;
    return current !== undefined && current.trim() === instruction.trim()
      ? current
      : this.texts.clean(instruction);
  }

  private async scheduled(
    taskId: string,
    asked: AgentSchedule,
  ): Promise<Result<AgentScheduled, Failure>> {
    const [, unreadable] = this.readableCheck(asked.check ?? '');
    if (unreadable) return Fail(unreadable);
    const sourceId = asked.eventSourceId?.trim() || undefined;
    if (sourceId && !(await this.sources.exists(sourceId)))
      return Fail(new InvalidRepeatFailure('That event source does not exist.'));
    await this.noteWaiting(taskId);
    // Nothing is awaited from here to the write, so what is decided is what is written.
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const input = { ...asked, instruction: this.written(taskId, asked.instruction) };
    if (!input.instruction) return Fail(new InvalidRepeatFailure('Say what to do at each run.'));
    const change = this.waitsForUser(taskId, input);
    const check = input.check?.trim() || undefined;
    if (check && !change && !input.checkApproved) {
      return Fail(
        new InvalidRepeatFailure(
          'The automation changed while the call was under way, so the check was not approved: call again.',
        ),
      );
    }
    const current = task.repeat;
    // An automation that starts on events is built from what it is: a call never takes away what else starts its rounds.
    const [scheduled, failure] = this.repeats.schedule(
      taskId,
      current?.onEvent
        ? {
            ...this.inputOf(current, { everySeconds: input.everySeconds }),
            ...this.heldOf(current),
          }
        : {
            instruction: input.instruction,
            everySeconds: input.everySeconds,
            ...(check ? { check } : {}),
          },
    );
    if (failure) return Fail(failure);
    const over = this.inputOf(scheduled.repeat!, {});
    const trigger = sourceId !== undefined && current?.onEvent?.sourceId !== sourceId;
    if (trigger) {
      const [, kept] = await this.keep(taskId, 'trigger', this.started(over, sourceId), over);
      if (kept) return Fail(this.notKept(kept));
    }
    // A call that asks for no change withdraws the one waiting, so it never comes back over what the user set since.
    const [, unkept] = change
      ? await this.keep(taskId, 'change', this.changedPlan(over, input), over)
      : await this.withdraw(taskId, 'change');
    if (unkept) return Fail(this.notKept(unkept));
    const [, stale] = await this.refresh(taskId, over, sourceId);
    if (stale) return Fail(this.notKept(stale));
    if (trigger || change) this.events.publish({ type: 'office.changed' });
    return Ok({ task: scheduled, waiting: { trigger, change } });
  }

  private async approved(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, EventProposalNotFoundFailure | EventProposalOutdatedFailure | Failure>> {
    const [proposal, failure] = await this.waiting(proposalId);
    if (failure) return Fail(failure);
    const { onEvent } = proposal.runs;
    if (proposal.kind === 'trigger' && !onEvent)
      return Fail(new InvalidRepeatFailure('This proposal does not say what to start on.'));
    if (proposal.kind === 'trigger' && !(await this.sources.exists(onEvent!.sourceId)))
      return Fail(new EventProposalOutdatedFailure(proposalId));
    const repeat = this.journal.get(proposal.taskId)?.repeat;
    if (!repeat) return Fail(new InvalidRepeatFailure('This task does not repeat any more.'));
    if (!isDeepStrictEqual(this.inputOf(repeat, {}), proposal.over))
      return Fail(new EventProposalOutdatedFailure(proposalId));
    const [edited, editFailure] = this.repeats.edit(
      proposal.taskId,
      proposal.kind === 'trigger'
        ? { ...proposal.runs, onEvent: { ...onEvent!, types } }
        : proposal.runs,
    );
    if (editFailure) return Fail(editFailure);
    const [, decideFailure] = await this.decide(proposal, 'approved');
    if (decideFailure) return Fail(decideFailure);
    // What else waits for this task was made over the automation before: show what it would set up now. The approval
    // stands if that cannot be kept, as a proposal left behind is refused when approved.
    await this.refresh(proposal.taskId, this.inputOf(edited.repeat!, {}));
    return Ok(undefined);
  }

  /**
   * `over`, starting on the source's events. The types are the user's to choose, and their rounds an hour stay; the
   * conditions and fields of another source do not.
   */
  private started(over: AutomationPlan, sourceId: string): AutomationPlan {
    const roundsPerHour = over.onEvent?.roundsPerHour;
    return {
      ...over,
      onEvent: { sourceId, types: [], ...(roundsPerHour ? { roundsPerHour } : {}) },
    };
  }

  /** `over`, doing what the agent asks. */
  private changedPlan(over: AutomationPlan, asked: Held): AutomationPlan {
    const { check: _old, ...kept } = over;
    return { ...kept, ...this.heldOf(asked) };
  }

  private heldOf({ instruction, check, everySeconds }: Held): Held {
    const command = check?.trim();
    return {
      instruction: instruction.trim(),
      everySeconds,
      ...(command ? { check: command } : {}),
    };
  }

  /**
   * Replaces each pending proposal of the task made over another automation than the one now, so what the user sees is what
   * approving gives, under a new id. A trigger for the source the automation has, or once the agent asks for that source
   * (`asked`), is dropped.
   */
  private async refresh(
    taskId: string,
    over: AutomationPlan,
    asked?: string,
  ): Promise<Result<void, StorageFailure>> {
    const [all, failure] = await this.proposals.list();
    if (failure) return Fail(failure);
    let replaced = false;
    for (const old of all.filter((one) => one.taskId === taskId && one.state === 'pending')) {
      const sourceId = old.runs.onEvent?.sourceId;
      const trigger = old.kind === 'trigger';
      const unwanted = trigger && asked !== undefined && over.onEvent?.sourceId === asked;
      if (!unwanted && isDeepStrictEqual(old.over, over)) continue;
      replaced = true;
      const useless = unwanted || (trigger && over.onEvent?.sourceId === sourceId);
      if (useless) {
        const [, removeFailure] = await this.proposals.remove(old.id);
        if (removeFailure) return Fail(removeFailure);
        continue;
      }
      const runs =
        old.kind === 'change' ? this.changedPlan(over, old.runs) : this.started(over, sourceId!);
      const [, keepFailure] = await this.keep(taskId, old.kind, runs, over);
      if (keepFailure) return Fail(keepFailure);
    }
    if (replaced) this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  private inputOf(repeat: TaskRepeat | AutomationPlan, over: Partial<RepeatInput>): RepeatInput {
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
    this.hadWaiting.delete(proposal.taskId);
    await this.trim();
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  private async pendingOf(
    taskId: string,
    kind: EventTriggerProposal['kind'],
  ): Promise<Result<readonly EventTriggerProposal[], StorageFailure>> {
    const [all, failure] = await this.proposals.list();
    if (failure) return Fail(failure);
    return Ok(
      all.filter((one) => one.taskId === taskId && one.kind === kind && one.state === 'pending'),
    );
  }

  /** Removes what waits for the task of this kind. */
  private async withdraw(
    taskId: string,
    kind: EventTriggerProposal['kind'],
  ): Promise<Result<void, StorageFailure>> {
    const [waiting, failure] = await this.pendingOf(taskId, kind);
    if (failure) return Fail(failure);
    for (const old of waiting) {
      const [, removeFailure] = await this.proposals.remove(old.id);
      if (removeFailure) return Fail(removeFailure);
    }
    if (waiting.length > 0) this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * Keeps a proposal pending for the task in place of the pending ones of the same kind. One that already says exactly this
   * stays, with its id. It is marked as updated when it takes another's place: one of its kind, or whatever a call found
   * waiting for the task and the user has not decided on since.
   */
  private async keep(
    taskId: string,
    kind: EventTriggerProposal['kind'],
    runs: AutomationPlan,
    over: AutomationPlan,
  ): Promise<Result<void, StorageFailure>> {
    const [before, failure] = await this.pendingOf(taskId, kind);
    if (failure) return Fail(failure);
    if (before.some((one) => isDeepStrictEqual([one.runs, one.over], [runs, over])))
      return Ok(undefined);
    const [, removeFailure] = await this.withdraw(taskId, kind);
    if (removeFailure) return Fail(removeFailure);
    const replaces = before.length > 0 || this.hadWaiting.has(taskId);
    return this.proposals.save({
      id: this.ids.newId('event-proposal'),
      taskId,
      kind,
      runs,
      over,
      state: 'pending',
      requestedAt: this.clock.now(),
      ...(replaces ? { updated: true } : {}),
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
