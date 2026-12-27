import { EVENT_ROUNDS_PER_HOUR } from '@cubo/contract/kernel/EventSources';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../ports/System';
import { EventTooManyFailure } from './EventTooManyFailure';

/** Wrong secrets of anyone in a minute: past it, a wrong secret is told to wait. A right secret never counts, so a flood of wrong ones cannot lock a sender out. */
export const EVENT_PREAUTH_PER_MINUTE = 300;
/** Events a source takes in a minute, counting only requests that held its secret. */
export const EVENT_SOURCE_PER_MINUTE = 60;
/** Authenticated events a source takes in ten minutes: the next one pauses it until the user resumes it. */
export const EVENT_FLOOD_EVENTS = 600;
export const EVENT_FLOOD_WINDOW_MS = 600_000;
/** Requests of a source that signs that prove nothing (a wrong signature, a duplicate, a body too large) the office writes down in a minute. */
export const EVENT_UNPROVEN_PER_MINUTE = 30;
/** Requests of a source that signs that may be read and checked at once: each holds a body of up to 64 KB. */
export const EVENT_UNPROVEN_READING = 16;
/** Of those, how many one address may hold, so that one sender that stalls leaves room for the others. */
export const EVENT_UNPROVEN_READING_PER_PEER = 8;
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;

const PREAUTH = 'preauth';

/**
 * The limits of the event path, in memory, on the clock: all wrong secrets together, each source's
 * authenticated requests, and the rounds events start for each automation in an hour.
 */
@Injectable()
export class EventRateLimits {
  private readonly hits = new Map<string, number[]>();
  private readonly reading = new Map<string, number>();
  /** The verified events already counted towards a source's flood, by key, with when. */
  private readonly counted = new Map<string, number>();

  constructor(private readonly clock: Clock) {}

  /** One wrong secret of anyone. */
  takePreAuth(): Result<void, EventTooManyFailure> {
    return this.take(PREAUTH, MINUTE_MS, EVENT_PREAUTH_PER_MINUTE);
  }

  /** One request that held the source's secret. */
  takeSource(sourceId: string): Result<void, EventTooManyFailure> {
    return this.take(`source:${sourceId}`, MINUTE_MS, EVENT_SOURCE_PER_MINUTE);
  }

  /** One request that held the source's secret, taken or not: how many such requests the last ten minutes held, this one included. */
  noteFlood(sourceId: string, event?: string): number {
    const key = `flood:${sourceId}`;
    const now = Date.parse(this.clock.now());
    const before = this.within(key, EVENT_FLOOD_WINDOW_MS);
    if (event !== undefined && this.countedBefore(event, now)) return before.length;
    const recent = [...before, now];
    this.hits.set(key, recent);
    return recent.length;
  }

  /** Whether the event was counted within the flood's window; it is remembered as counted either way. */
  private countedBefore(event: string, now: number): boolean {
    // Oldest first: a key is only ever added once while it is kept.
    for (const [key, at] of this.counted) {
      if (at > now - EVENT_FLOOD_WINDOW_MS) break;
      this.counted.delete(key);
    }
    if (this.counted.has(event)) return true;
    this.counted.set(event, now);
    return false;
  }

  /** One request of a source that signs that proved nothing. It never counts towards the source's limit or its flood. */
  takeUnproven(sourceId: string): Result<void, EventTooManyFailure> {
    return this.take(`unproven:${sourceId}`, MINUTE_MS, EVENT_UNPROVEN_PER_MINUTE);
  }

  /** A request whose body is about to be read and checked; call what it returns once the request is done with. */
  startReading(sourceId: string, peer: string): Result<() => void, EventTooManyFailure> {
    const keys = [sourceId, `${sourceId} ${peer}`] as const;
    const [all, own] = keys.map((key) => this.reading.get(key) ?? 0);
    if (all! >= EVENT_UNPROVEN_READING || own! >= EVENT_UNPROVEN_READING_PER_PEER)
      return Fail(new EventTooManyFailure(1));
    for (const key of keys) this.reading.set(key, (this.reading.get(key) ?? 0) + 1);
    return Ok(() => {
      for (const key of keys) {
        const left = (this.reading.get(key) ?? 1) - 1;
        if (left > 0) this.reading.set(key, left);
        else this.reading.delete(key);
      }
    });
  }

  /** Whether the automation may start another round on events now, under the cap its user set (twelve an hour when none). */
  roundAllowed(taskId: string, perHour: number = EVENT_ROUNDS_PER_HOUR): boolean {
    return this.within(`rounds:${taskId}`, HOUR_MS).length < perHour;
  }

  /** A round started, or was tried: it counts towards the hour's cap even when its send failed. */
  noteRound(taskId: string): void {
    const key = `rounds:${taskId}`;
    this.hits.set(key, [...this.within(key, HOUR_MS), Date.parse(this.clock.now())]);
  }

  /** What the office keeps of a source or an automation is forgotten when it goes. */
  forget(id: string): void {
    this.hits.delete(`source:${id}`);
    this.hits.delete(`flood:${id}`);
    this.hits.delete(`rounds:${id}`);
    this.hits.delete(`unproven:${id}`);
  }

  private take(key: string, windowMs: number, max: number): Result<void, EventTooManyFailure> {
    const now = Date.parse(this.clock.now());
    const recent = this.within(key, windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return Fail(new EventTooManyFailure(Math.ceil((recent[0]! + windowMs - now) / 1000)));
    }
    this.hits.set(key, [...recent, now]);
    return Ok(undefined);
  }

  private within(key: string, windowMs: number): number[] {
    const since = Date.parse(this.clock.now()) - windowMs;
    return (this.hits.get(key) ?? []).filter((at) => at > since);
  }
}
