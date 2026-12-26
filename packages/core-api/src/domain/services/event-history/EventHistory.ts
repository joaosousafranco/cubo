import { type EventDayCounts, MAX_EVENT_DATA_FIELDS } from '@cubo/contract/kernel/EventSources';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventLogRepository } from '../../../repositories/event-log-repository/EventLogRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventLogs } from '../../models/EventLogs';
import type { EventHistoryLine, EventLog, HeldEvent } from '../../models/EventSource';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OutsideText } from '../../models/OutsideText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PayloadSecrets } from '../../models/PayloadSecrets';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';

const MAX_TYPE_POINTS = 100;
const MAX_ID_POINTS = 200;
const MAX_FIELD_POINTS = 100;

/** Whether an event id is new, or was seen in the last 24 hours. */
export type Admission = 'new' | 'duplicate';

/**
 * What the office keeps of each source's events: the ids seen lately, the history's last 100 lines (metadata only) and what
 * waits in memory for a round. Every change to a source's log goes through here, one at a time, so none is lost.
 */
@Injectable()
export class EventHistory {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repository: EventLogRepository,
    private readonly logs: EventLogs,
    private readonly outsideText: OutsideText,
    private readonly payloadSecrets: PayloadSecrets,
    private readonly clock: Clock,
  ) {}

  /** Remembers an event id, unless it was seen within the window. Call it only once the event's shape is right. */
  admit(
    sourceId: string,
    digest: string,
    dataFields: readonly string[] = [],
  ): Promise<Result<Admission, StorageFailure>> {
    return this.serially(async () => {
      const now = this.clock.now();
      const log = await this.read(sourceId);
      if (log[1]) return Fail(log[1]);
      if (this.logs.isSeen(log[0], digest, now)) return Ok('duplicate' as const);
      const { log: seen, evicted } = this.logs.withSeen(log[0], digest, now);
      const noted = evicted
        ? this.logs.withHistory(seen, { at: now, outcome: 'refused', reason: 'ids-evicted' })
        : seen;
      const [, failure] = await this.repository.save(this.withFields(noted, dataFields));
      return failure ? Fail(failure) : Ok('new' as const);
    });
  }

  /** Adds a line to the source's history; a type and an id, which the sender chose, are cleaned, hidden of secrets and cut. */
  note(
    sourceId: string,
    line: Omit<EventHistoryLine, 'at'>,
  ): Promise<Result<void, StorageFailure>> {
    return this.change(sourceId, (log) =>
      this.logs.withHistory(log, {
        ...line,
        at: this.clock.now(),
        ...(line.type !== undefined ? { type: this.tidy(line.type, MAX_TYPE_POINTS) } : {}),
        ...(line.id !== undefined ? { id: this.tidy(line.id, MAX_ID_POINTS) } : {}),
      }),
    );
  }

  /** What waits in memory for a round, for the history to say if the office stops first. */
  holding(sourceId: string, held: readonly HeldEvent[]): Promise<Result<void, StorageFailure>> {
    const tidied = held.map(({ taskId, type, id }) => ({
      taskId,
      type: this.tidy(type, MAX_TYPE_POINTS),
      id: this.tidy(id, MAX_ID_POINTS),
    }));
    return this.change(sourceId, (log) => this.logs.withHeld(log, tidied));
  }

  /** At start: each automation that had events waiting when the office stopped gets one line saying they were lost. */
  recover(): Promise<Result<void, StorageFailure>> {
    return this.serially(async () => {
      const [all, failure] = await this.repository.list();
      if (failure) return Fail(failure);
      for (const log of all.filter((candidate) => candidate.held.length > 0)) {
        const now = this.clock.now();
        const lines = [...new Set(log.held.map((held) => held.taskId))].map(
          (taskId): EventHistoryLine => ({
            at: now,
            outcome: 'lost',
            taskId,
            lost: log.held
              .filter((held) => held.taskId === taskId)
              .map(({ type, id }) => ({
                type: this.tidy(type, MAX_TYPE_POINTS),
                id: this.tidy(id, MAX_ID_POINTS),
              })),
          }),
        );
        const recovered = lines.reduce(
          (current, line) => this.logs.withHistory(current, line),
          log,
        );
        const [, saveFailure] = await this.repository.save(this.logs.withHeld(recovered, []));
        if (saveFailure) return Fail(saveFailure);
      }
      return Ok(undefined);
    });
  }

  /** The data field names of the source's last event that held data, if it had one. */
  async dataFields(sourceId: string): Promise<readonly string[] | undefined> {
    const [log] = await this.repository.get(sourceId);
    return log?.dataFields;
  }

  /** The source's last event time, if it had one. */
  async lastEventAt(sourceId: string): Promise<string | undefined> {
    const [log] = await this.repository.get(sourceId);
    return log?.lastEventAt;
  }

  /** The source's last 100 history lines, the newest first. */
  async lines(sourceId: string): Promise<Result<readonly EventHistoryLine[], StorageFailure>> {
    const [log, failure] = await this.repository.get(sourceId);
    return failure ? Fail(failure) : Ok([...(log?.history ?? [])].reverse());
  }

  /** What the source took today, since midnight on this computer. */
  async today(sourceId: string): Promise<EventDayCounts> {
    const [log] = await this.repository.get(sourceId);
    return this.logs.countsSince(
      log ?? this.logs.empty(sourceId),
      this.logs.startOfDay(this.clock.now()),
    );
  }

  /** The source is gone: its log goes with it. */
  forget(sourceId: string): Promise<Result<void, StorageFailure>> {
    return this.serially(() => this.repository.remove(sourceId));
  }

  /** The log with the field names of an event that held data; an event with none leaves the names as they were. */
  private withFields(log: EventLog, names: readonly string[]): EventLog {
    if (names.length === 0) return log;
    const tidied = new Set(names.map((name) => this.tidy(name, MAX_FIELD_POINTS)));
    return { ...log, dataFields: [...tidied].slice(0, MAX_EVENT_DATA_FIELDS) };
  }

  /** What a sender chose, cleaned, then hidden of secrets while it is whole, and only then cut. */
  private tidy(text: string, points: number): string {
    const whole = this.outsideText.clean(text, Number.POSITIVE_INFINITY);
    return this.outsideText.clean(this.payloadSecrets.hide(whole, []).text, points);
  }

  private change(
    sourceId: string,
    change: (log: EventLog) => EventLog,
  ): Promise<Result<void, StorageFailure>> {
    return this.serially(async () => {
      const [log, failure] = await this.read(sourceId);
      if (failure) return Fail(failure);
      return this.repository.save(change(log));
    });
  }

  private async read(sourceId: string): Promise<Result<EventLog, StorageFailure>> {
    const [log, failure] = await this.repository.get(sourceId);
    return failure ? Fail(failure) : Ok(log ?? this.logs.empty(sourceId));
  }

  private serially<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run, run);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
