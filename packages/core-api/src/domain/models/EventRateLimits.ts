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
  noteFlood(sourceId: string): number {
    const key = `flood:${sourceId}`;
    const recent = [...this.within(key, EVENT_FLOOD_WINDOW_MS), Date.parse(this.clock.now())];
    this.hits.set(key, recent);
    return recent.length;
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
