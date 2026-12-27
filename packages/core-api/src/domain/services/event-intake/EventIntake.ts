import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourceSecretsRepository } from '../../../repositories/event-source-secrets-repository/EventSourceSecretsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesRepository } from '../../../repositories/event-sources-repository/EventSourcesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventFilter } from '../../models/EventFilter';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventPayload } from '../../models/EventPayload';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EVENT_FLOOD_EVENTS, EventRateLimits, HOUR_MS } from '../../models/EventRateLimits';
import { EventRefusedFailure } from '../../models/EventRefusedFailure';
import type { EventSource } from '../../models/EventSource';
import { EventSourcePausedFailure } from '../../models/EventSourcePausedFailure';
import type { EventTooManyFailure } from '../../models/EventTooManyFailure';
import { EventUnauthorizedFailure } from '../../models/EventUnauthorizedFailure';
import type { IncomingEvent } from '../../models/IncomingEvent';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSecrets } from '../../ports/EventSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventHistory } from '../event-history/EventHistory';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventRounds } from '../event-rounds/EventRounds';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type EventProof, EventSignature } from '../event-signature/EventSignature';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** Wrong secrets in a row, on a source that exists, before the user is told. */
export const REFUSED_BEFORE_NOTICE = 10;
/** What the intake may answer an event with that it does not take. */
export type EventNotTaken =
  EventRefusedFailure | EventTooManyFailure | EventSourcePausedFailure | StorageFailure;
/** A source's id is 20 to 64 lower-case letters and digits; anything else is not one. */
const SOURCE_ID = /^[a-z0-9]{20,64}$/;

/**
 * What the office does with a request that reached its event path, after the edge has checked who and how: who the sender is
 * (a source's secret, by digest), what each source takes in a minute, and what an accepted event does: its id is remembered,
 * and each automation that started on its type gets it. The answer does not wait for any round.
 */
@Injectable()
export class EventIntake {
  private readonly streaks = new Map<string, number>();
  private readonly badSignatures = new Map<string, number>();
  private readonly toldAt = new Map<string, number>();
  private tail: Promise<unknown> = Promise.resolve();
  private readonly pauses = new Map<string, Promise<void>>();

  constructor(
    private readonly sources: EventSourcesRepository,
    private readonly secrets: EventSourceSecretsRepository,
    private readonly eventSecrets: EventSecrets,
    private readonly limits: EventRateLimits,
    private readonly payload: EventPayload,
    private readonly signature: EventSignature,
    private readonly filter: EventFilter,
    private readonly history: EventHistory,
    private readonly rounds: EventRounds,
    private readonly journal: TaskJournal,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** One wrong secret of anyone, against the limit of all of them. A right secret never counts against it. */
  failedCheck(): Result<void, EventTooManyFailure> {
    return this.limits.takePreAuth();
  }

  /**
   * Whose secret this is. A source that does not exist, an id that is not one and a wrong secret all answer the same, so a
   * sender cannot learn which sources exist. Ten wrong secrets in a row on a source that exists tell the user.
   */
  async authenticate(
    sourceId: string,
    presented: string,
  ): Promise<Result<EventSource, EventUnauthorizedFailure | StorageFailure>> {
    if (!SOURCE_ID.test(sourceId)) return Fail(new EventUnauthorizedFailure());
    const [source, sourceFailure] = await this.sources.get(sourceId);
    if (sourceFailure) return Fail(sourceFailure);
    const [stored, secretFailure] = await this.secrets.get(sourceId);
    if (secretFailure) return Fail(secretFailure);
    if (!source || !stored) return Fail(new EventUnauthorizedFailure());
    if (!this.eventSecrets.same(this.eventSecrets.digest(presented), stored.secretDigest)) {
      this.refusedAgain(source);
      return Fail(new EventUnauthorizedFailure());
    }
    this.streaks.delete(sourceId);
    return Ok(source);
  }

  /**
   * Before the body of a request to a source that signs is read: only so many are read and checked at once. Call what it
   * returns once the request is done with.
   */
  startReading(source: EventSource, peer: string): Result<() => void, EventTooManyFailure> {
    return this.limits.startReading(source.id, peer);
  }

  /**
   * A sender that held the secret. A source paused for flooding takes nothing. Every such request counts towards the flood (a
   * wrong secret never does, so nobody can pause a source without its secret): the 601st in ten minutes pauses the source
   * until the user resumes it, and tells them. Otherwise the source's own minute limit applies.
   */
  async take(
    source: EventSource,
    event?: string,
  ): Promise<Result<void, EventTooManyFailure | EventSourcePausedFailure>> {
    if (source.pausedAt) return Fail(new EventSourcePausedFailure());
    const count = this.limits.noteFlood(source.id, event);
    if (count > EVENT_FLOOD_EVENTS) {
      // Each request over the line tries the pause until it is kept: one that could not be saved is tried again by the next.
      await this.pause(source);
      return Fail(new EventSourcePausedFailure());
    }
    return this.limits.takeSource(source.id);
  }

  /**
   * What the office notes of a request it refused after the sender was known: a line of metadata. From a source that signs,
   * only so many a minute, as nothing proved who sent it.
   */
  async refused(source: EventSource, reason: string, size?: number): Promise<void> {
    if (source.signing && this.limits.takeUnproven(source.id)[1]) return;
    await this.history.note(source.id, {
      outcome: 'refused',
      reason,
      ...(size !== undefined ? { size } : {}),
    });
  }

  /**
   * An event from a sender that held the secret and sent a body that fit; from a source that signs, one signed with its key
   * too, and only such a verified event, not seen before, counts towards the source's limits. One at a time, so ids are
   * checked in order.
   */
  receive(
    source: EventSource,
    raw: Buffer,
    proof: EventProof = {},
  ): Promise<Result<void, EventNotTaken>> {
    return this.queued(() => this.accept(source, raw, proof));
  }

  /** A harmless event of type `test`, to see the path work from the console. */
  sendTest(source: EventSource): Promise<Result<void, EventNotTaken>> {
    const body = JSON.stringify({
      type: 'test',
      id: this.ids.newId('event'),
      summary: 'A test event sent from the console.',
    });
    // The console sends it from inside the office: the sender's signature is the one check that has no one to sign it.
    return this.queued(() => this.accept(source, Buffer.from(body, 'utf8'), undefined));
  }

  private queued<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private async accept(
    source: EventSource,
    raw: Buffer,
    proof: EventProof | undefined,
  ): Promise<Result<void, EventNotTaken>> {
    const signed = proof !== undefined && source.signing === true;
    const [event, refused] = this.payload.read(raw, source.id, this.clock.now());
    if (refused) return this.refuse(source, refused, raw.length, signed);
    // Before the id is remembered: an event with a bad signature never takes its id from the sender who signs it right.
    if (signed) {
      const [stored, failure] = await this.secrets.get(source.id);
      if (failure) return Fail(failure);
      if (!this.signature.holds(stored?.signingKey, proof, event.id, raw)) {
        this.signedWrong(source);
        return this.refuse(source, new EventRefusedFailure('signature'), raw.length, signed);
      }
      this.badSignatures.delete(source.id);
    }
    const digest = this.eventSecrets.digest(`${source.id}\n${event.id}`);
    if (signed) {
      const [seen, failure] = await this.history.seen(source.id, digest);
      if (failure) return Fail(failure);
      if (seen) return this.duplicate(source, event, signed);
      // Sent again after it was held, the same event counts towards the flood no more.
      const [, held] = await this.take(source, digest);
      if (held) return Fail(held);
    }
    const [admitted, failure] = await this.history.admit(
      source.id,
      digest,
      Object.keys(event.data ?? {}),
    );
    if (failure) return Fail(failure);
    if (admitted === 'duplicate') return this.duplicate(source, event, signed);
    await this.deliver(source, event);
    return Ok(undefined);
  }

  /** From a source that signs, a request that proved nothing is told to wait once its minute's share is used up. */
  private async refuse(
    source: EventSource,
    refused: EventRefusedFailure,
    size: number,
    unproven: boolean,
  ): Promise<Result<void, EventRefusedFailure | EventTooManyFailure>> {
    if (unproven) {
      const [, busy] = this.limits.takeUnproven(source.id);
      if (busy) return Fail(busy);
    }
    await this.history.note(source.id, { outcome: 'refused', reason: refused.reason, size });
    return Fail(refused);
  }

  /** An id seen already. Sent again by a sender that signs, it costs no more lines than other requests that prove nothing. */
  private async duplicate(
    source: EventSource,
    event: IncomingEvent,
    signed: boolean,
  ): Promise<Result<void, EventRefusedFailure>> {
    if (!signed || !this.limits.takeUnproven(source.id)[1]) {
      await this.history.note(source.id, {
        outcome: 'duplicate',
        type: event.type,
        id: event.id,
        size: event.size,
      });
    }
    return Fail(new EventRefusedFailure('duplicate'));
  }

  /** Ten wrong signatures in a row tell the user, at most once an hour. The source is never paused for them. */
  private signedWrong(source: EventSource): void {
    const streak = (this.badSignatures.get(source.id) ?? 0) + 1;
    this.badSignatures.set(source.id, streak);
    const now = Date.parse(this.clock.now());
    const told = this.toldAt.get(source.id);
    if (streak < REFUSED_BEFORE_NOTICE || (told !== undefined && now - told < HOUR_MS)) return;
    this.toldAt.set(source.id, now);
    this.badSignatures.delete(source.id);
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'eventSourceBadSignature',
        sourceId: source.id,
        sourceName: source.name,
        count: streak,
      },
    });
  }

  /** The event goes to each automation whose type and conditions it meets; one that none wants is a line in the history. */
  private async deliver(source: EventSource, event: IncomingEvent): Promise<void> {
    const wanting = this.journal
      .all()
      .filter(
        (task) =>
          task.repeat?.onEvent?.sourceId === source.id &&
          this.filter.matches(task.repeat.onEvent, event),
      );
    if (wanting.length === 0) {
      await this.history.note(source.id, {
        outcome: 'noMatch',
        type: event.type,
        id: event.id,
        size: event.size,
      });
      return;
    }
    for (const [index, task] of wanting.entries()) {
      const outcome = await this.rounds.offer(task, event);
      await this.history.note(
        source.id,
        { outcome, type: event.type, id: event.id, size: event.size, taskId: task.id },
        index === 0,
      );
    }
  }

  /**
   * The source takes nothing more until the user resumes it. It is read again first, so a source removed (or paused) meanwhile is
   * not brought back; if the pause cannot be kept, nothing is told and the next request over the line tries again, while the
   * count still refuses for ten minutes.
   */
  private pause(source: EventSource): Promise<void> {
    const inFlight = this.pauses.get(source.id);
    if (inFlight) return inFlight;
    const attempt = this.keepPause(source).finally(() => this.pauses.delete(source.id));
    this.pauses.set(source.id, attempt);
    return attempt;
  }

  /** One attempt at the pause; requests that arrive while it runs share it, and the next one after it tries again. */
  private async keepPause(source: EventSource): Promise<void> {
    const [current] = await this.sources.get(source.id);
    if (!current || current.pausedAt) return;
    const [, saveFailure] = await this.sources.save({ ...current, pausedAt: this.clock.now() });
    if (saveFailure) return;
    await this.history.note(source.id, { outcome: 'refused', reason: 'flood' });
    this.events.publish({
      type: 'notice',
      notice: { kind: 'eventSourcePaused', sourceId: source.id, sourceName: source.name },
    });
  }

  private refusedAgain(source: EventSource): void {
    const streak = (this.streaks.get(source.id) ?? 0) + 1;
    this.streaks.set(source.id, streak);
    if (streak !== REFUSED_BEFORE_NOTICE) return;
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'eventSourceRefused',
        sourceId: source.id,
        sourceName: source.name,
        count: streak,
      },
    });
  }
}
