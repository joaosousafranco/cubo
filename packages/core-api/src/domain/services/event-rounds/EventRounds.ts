import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesRepository } from '../../../repositories/event-sources-repository/EventSourcesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventBlock } from '../../models/EventBlock';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventFilter } from '../../models/EventFilter';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventRateLimits } from '../../models/EventRateLimits';
import type { IncomingEvent } from '../../models/IncomingEvent';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Repeat } from '../../models/Repeat';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeSecrets } from '../../ports/OfficeSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventHistory } from '../event-history/EventHistory';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../task-repeats/TaskRepeats';

/** An automation keeps at most this many events waiting for a round: past it, the oldest are dropped and counted. */
export const MAX_WAITING_EVENTS = 20;
const NONCE_LENGTH = 6;

/** What happened to an event given to an automation: it starts a round now, it waits for one, or the automation is paused. */
export type Offered = 'round' | 'queued' | 'held' | 'paused';

type Waiting = {
  readonly events: readonly IncomingEvent[];
  readonly dropped: number;
  /** Some of these events came while the office hours were closed. */
  readonly late: boolean;
};

/**
 * Where events wait for their round. An automation runs one round at a time: events that arrive while it works wait here, in
 * memory, and the next round takes them together, newest first. At most 12 rounds an hour start from events. An automation
 * with office hours starts none outside them: what comes then is held, and one round takes it all when the hours open. What
 * waits is lost if the office stops, and the source's history says so at the next start.
 */
@Injectable()
export class EventRounds {
  private readonly queues = new Map<string, Waiting>();
  private readonly starting = new Set<string>();

  constructor(
    private readonly journal: TaskJournal,
    private readonly repeats: TaskRepeats,
    private readonly repeat: Repeat,
    private readonly limits: EventRateLimits,
    private readonly history: EventHistory,
    private readonly sources: EventSourcesRepository,
    private readonly officeSecrets: OfficeSecrets,
    private readonly block: EventBlock,
    private readonly filter: EventFilter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** Gives an event to an automation that started on it; a paused automation does not even queue it. */
  async offer(task: Task, event: IncomingEvent): Promise<Offered> {
    if (task.repeat?.paused) return 'paused';
    const open = this.repeat.eventHoursOpen(task, this.clock.now());
    const waiting = this.push(task.id, event, !open);
    if (!this.ready(task)) {
      await this.mark([event.sourceId]);
      return open ? 'queued' : 'held';
    }
    const taken = this.take(task.id, waiting);
    await this.mark([event.sourceId]);
    void this.run(task.id, taken);
    return 'round';
  }

  /** On every tick: waiting events start their round once the automation is between turns and its hour allows. */
  async drain(): Promise<void> {
    const runs: Promise<void>[] = [];
    for (const [taskId, waiting] of [...this.queues]) {
      const task = this.journal.get(taskId);
      if (!task?.repeat?.onEvent) {
        this.queues.delete(taskId);
        await this.mark(this.sourcesOf(waiting));
        continue;
      }
      if (!this.ready(task)) continue;
      const taken = this.take(taskId, waiting);
      await this.mark(this.sourcesOf(taken));
      runs.push(this.run(taskId, taken));
    }
    await Promise.all(runs);
  }

  /** At start: what waited when the office stopped is reported lost in the history of its source. */
  async recover(): Promise<void> {
    await this.history.recover();
  }

  private ready(task: Task): boolean {
    return (
      this.queues.has(task.id) &&
      !this.starting.has(task.id) &&
      this.repeat.eventRoundReady(task) &&
      this.repeat.eventHoursOpen(task, this.clock.now()) &&
      this.limits.roundAllowed(task.id, task.repeat?.onEvent?.roundsPerHour)
    );
  }

  private push(taskId: string, event: IncomingEvent, late: boolean): Waiting {
    const waiting = this.queues.get(taskId) ?? { events: [], dropped: 0, late: false };
    const events = [...waiting.events, event];
    const over = Math.max(0, events.length - MAX_WAITING_EVENTS);
    const kept = {
      events: events.slice(over),
      dropped: waiting.dropped + over,
      late: waiting.late || late,
    };
    this.queues.set(taskId, kept);
    return kept;
  }

  /** Takes what waits for a round that starts now; the round counts towards the hour's cap even if its send fails. */
  private take(taskId: string, waiting: Waiting): Waiting {
    this.queues.delete(taskId);
    this.starting.add(taskId);
    this.limits.noteRound(taskId);
    return waiting;
  }

  /** Never rejects: a round that throws puts its events back and says so in the history, as one that could not start does. */
  private async run(taskId: string, taken: Waiting): Promise<void> {
    try {
      await this.start(taskId, taken);
    } catch {
      await this.giveBack(taskId, taken);
    } finally {
      this.starting.delete(taskId);
    }
  }

  private async giveBack(taskId: string, taken: Waiting): Promise<void> {
    try {
      await this.restore(taskId, taken);
      for (const sourceId of this.sourcesOf(taken)) {
        await this.history.note(sourceId, { outcome: 'queued', reason: 'round-failed', taskId });
      }
    } catch {
      // The storage failed as well: the events wait in memory, and a stop will tell them as lost.
    }
  }

  private async start(taskId: string, taken: Waiting): Promise<void> {
    const task = this.journal.get(taskId);
    const trigger = task?.repeat?.onEvent;
    if (!trigger) return;
    // Events were admitted under the trigger as it was: an edit to its source, types or conditions leaves them out of this round.
    const events = taken.events.filter(
      (event) => event.sourceId === trigger.sourceId && this.filter.matches(trigger, event),
    );
    if (events.length === 0) return;
    const [source] = await this.sources.get(trigger.sourceId);
    // Without every secret the block cannot hide them: the round does not run, and its events wait for another.
    const [officeSecrets, secretsFailure] = await this.officeSecrets.list();
    if (secretsFailure) {
      await this.restore(taskId, taken);
      return;
    }
    const block = this.block.build({
      sourceName: source?.name ?? '',
      events: [...events].reverse(),
      fields: trigger.fields ?? [],
      dropped: taken.dropped,
      officeSecrets,
      nonce: this.ids.newId('event').replaceAll('-', '').slice(0, NONCE_LENGTH),
    });
    const [, failure] = await this.repeats.runEvent(taskId, block);
    if (failure) {
      await this.restore(taskId, taken);
      return;
    }
    if (taken.late) {
      for (const sourceId of this.sourcesOf({ ...taken, events })) {
        await this.history.note(sourceId, { outcome: 'round', reason: 'hours-opened', taskId });
      }
    }
  }

  /** The round did not start: its events go back in front of any that came meanwhile. */
  private async restore(taskId: string, taken: Waiting): Promise<void> {
    const waiting = this.queues.get(taskId) ?? { events: [], dropped: 0, late: false };
    const events = [...taken.events, ...waiting.events];
    const over = Math.max(0, events.length - MAX_WAITING_EVENTS);
    this.queues.set(taskId, {
      events: events.slice(over),
      dropped: taken.dropped + waiting.dropped + over,
      late: taken.late || waiting.late,
    });
    await this.mark(this.sourcesOf(taken));
  }

  private sourcesOf(waiting: Waiting): string[] {
    return [...new Set(waiting.events.map((event) => event.sourceId))];
  }

  /** The history keeps a marker of what waits, so a stop can be told as lost. */
  private async mark(sourceIds: readonly string[]): Promise<void> {
    for (const sourceId of sourceIds) {
      const held = [...this.queues.entries()].flatMap(([taskId, waiting]) =>
        waiting.events
          .filter((event) => event.sourceId === sourceId)
          .map((event) => ({ taskId, type: event.type, id: event.id })),
      );
      await this.history.holding(sourceId, held);
    }
  }
}
