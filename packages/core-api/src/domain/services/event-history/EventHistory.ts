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
import { OfficeSecrets } from '../../ports/OfficeSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';

const MAX_TYPE_POINTS = 100;
const MAX_ID_POINTS = 200;
const MAX_FIELD_POINTS = 100;
/** How many names of an event's data are looked at, so a payload of thousands of keys costs no more than a few hundred. */
const MAX_FIELDS_SCANNED = MAX_EVENT_DATA_FIELDS * 10;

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
    private readonly officeSecrets: OfficeSecrets,
    private readonly clock: Clock,
  ) {}

  /** Whether an event id was seen within the window; it remembers nothing. */
  seen(sourceId: string, digest: string): Promise<Result<boolean, StorageFailure>> {
    return this.serially(async () => {
      const [log, failure] = await this.read(sourceId);
      return failure ? Fail(failure) : Ok(this.logs.isSeen(log, digest, this.clock.now()));
    });
  }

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
      // Only the field names need the secrets, to be cleaned of them.
      const [secrets, secretsFailure] = dataFields.length
        ? await this.officeSecrets.list()
        : Ok([] as readonly string[]);
      if (secretsFailure) return Fail(secretsFailure);
      if (this.logs.isSeen(log[0], digest, now)) return Ok('duplicate' as const);
      const { log: seen, evicted } = this.logs.withSeen(log[0], digest, now);
      const noted = evicted
        ? this.logs.withHistory(seen, { at: now, outcome: 'refused', reason: 'ids-evicted' })
        : seen;
      const [, failure] = await this.repository.save(this.withFields(noted, dataFields, secrets));
      return failure ? Fail(failure) : Ok('new' as const);
    });
  }

  /** Adds a line to the source's history (`counted` false: it is one more line of an event already counted); a type and an id, which the sender chose, are cleaned, hidden of secrets and cut. */
  note(
    sourceId: string,
    line: Omit<EventHistoryLine, 'at'>,
    counted = true,
  ): Promise<Result<void, StorageFailure>> {
    const sensitive = line.type !== undefined || line.id !== undefined;
    return this.change(sourceId, sensitive, (log, secrets) =>
      this.logs.withHistory(
        log,
        {
          ...line,
          at: this.clock.now(),
          ...(line.type !== undefined
            ? { type: this.tidy(line.type, MAX_TYPE_POINTS, secrets) }
            : {}),
          ...(line.id !== undefined ? { id: this.tidy(line.id, MAX_ID_POINTS, secrets) } : {}),
        },
        counted,
      ),
    );
  }

  /** What waits in memory for a round, for the history to say if the office stops first. */
  holding(sourceId: string, held: readonly HeldEvent[]): Promise<Result<void, StorageFailure>> {
    return this.change(sourceId, held.length > 0, (log, secrets) =>
      this.logs.withHeld(
        log,
        held.map(({ taskId, type, id }) => ({
          taskId,
          type: this.tidy(type, MAX_TYPE_POINTS, secrets),
          id: this.tidy(id, MAX_ID_POINTS, secrets),
        })),
      ),
    );
  }

  /** At start: each automation that had events waiting when the office stopped gets one line saying they were lost. */
  recover(): Promise<Result<void, StorageFailure>> {
    return this.serially(async () => {
      const [all, failure] = await this.repository.list();
      if (failure) return Fail(failure);
      const [secrets, secretsFailure] = await this.officeSecrets.list();
      if (secretsFailure) return Fail(secretsFailure);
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
                type: this.tidy(type, MAX_TYPE_POINTS, secrets),
                id: this.tidy(id, MAX_ID_POINTS, secrets),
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
    return this.logs.countsOn(log ?? this.logs.empty(sourceId), this.clock.now());
  }

  /** The source is gone: its log goes with it. */
  forget(sourceId: string): Promise<Result<void, StorageFailure>> {
    return this.serially(() => this.repository.remove(sourceId));
  }

  /**
   * The log with the field names of an event that held data; an event with none leaves the names as they were. A name
   * that cleaning, hiding or cutting would change is not the key the sender wrote, so it is left out: the picker could
   * not select it. At most 100 names are kept, from the first 1,000 looked at.
   */
  private withFields(
    log: EventLog,
    names: readonly string[],
    secrets: readonly string[],
  ): EventLog {
    if (names.length === 0) return log;
    const kept = new Set<string>();
    for (const name of names.slice(0, MAX_FIELDS_SCANNED)) {
      // Longer than the cut in code units is longer than it in points: no need to clean a name that cannot stay.
      if (name.length > MAX_FIELD_POINTS * 2 || this.tidy(name, MAX_FIELD_POINTS, secrets) !== name)
        continue;
      kept.add(name);
      if (kept.size === MAX_EVENT_DATA_FIELDS) break;
    }
    // Every name filtered out: a hostile event must not clear the picker the user has.
    return kept.size === 0 ? log : { ...log, dataFields: [...kept] };
  }

  /** What a sender chose, cleaned, then hidden of secrets (the office's own too) while it is whole, and only then cut. */
  private tidy(text: string, points: number, secrets: readonly string[]): string {
    const whole = this.outsideText.clean(text, Number.POSITIVE_INFINITY);
    return this.outsideText.clean(this.payloadSecrets.hide(whole, secrets).text, points);
  }

  private change(
    sourceId: string,
    needsSecrets: boolean,
    change: (log: EventLog, secrets: readonly string[]) => EventLog,
  ): Promise<Result<void, StorageFailure>> {
    return this.serially(async () => {
      const [log, failure] = await this.read(sourceId);
      if (failure) return Fail(failure);
      // Without every secret nothing the sender chose is written: a name or id could carry one. A line with none is saved anyway.
      const [secrets, secretsFailure] = needsSecrets
        ? await this.officeSecrets.list()
        : Ok([] as readonly string[]);
      if (secretsFailure) return Fail(secretsFailure);
      return this.repository.save(change(log, secrets));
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
