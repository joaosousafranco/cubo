import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { EventRefusedFailure } from './EventRefusedFailure';
import type { IncomingEvent } from './IncomingEvent';

export const MAX_EVENT_DEPTH = 10;
export const MAX_EVENT_KEYS = 200;
const MAX_TYPE = 100;
const MAX_ID = 200;

type Fields = Readonly<Record<string, unknown>>;

/** Reads the bytes a sender posted as an event, or says why they are not one. */
@Injectable()
export class EventPayload {
  read(
    raw: Buffer,
    sourceId: string,
    receivedAt: string,
  ): Result<IncomingEvent, EventRefusedFailure> {
    const parsed = this.parse(raw);
    if (!this.isFields(parsed)) return Fail(new EventRefusedFailure('shape'));
    if (this.depthOf(parsed) > MAX_EVENT_DEPTH) return Fail(new EventRefusedFailure('too-deep'));
    if (this.keysIn(parsed) > MAX_EVENT_KEYS) return Fail(new EventRefusedFailure('too-many-keys'));
    const { type, id, occurredAt, summary, data } = parsed;
    if (!this.isText(type, MAX_TYPE) || !this.isText(id, MAX_ID))
      return Fail(new EventRefusedFailure('shape'));
    if (
      occurredAt !== undefined &&
      (typeof occurredAt !== 'string' || Number.isNaN(Date.parse(occurredAt)))
    )
      return Fail(new EventRefusedFailure('shape'));
    if (summary !== undefined && typeof summary !== 'string')
      return Fail(new EventRefusedFailure('shape'));
    if (data !== undefined && !this.isFields(data)) return Fail(new EventRefusedFailure('shape'));
    return Ok({
      sourceId,
      type,
      id,
      receivedAt,
      size: raw.length,
      ...(occurredAt !== undefined ? { occurredAt } : {}),
      ...(summary !== undefined ? { summary } : {}),
      ...(data !== undefined ? { data } : {}),
    });
  }

  private parse(raw: Buffer): unknown {
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    } catch {
      return undefined;
    }
  }

  private isFields(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private isText(value: unknown, max: number): value is string {
    return typeof value === 'string' && value.length >= 1 && value.length <= max;
  }

  /** How many levels of objects and lists the value nests: a flat object is one. */
  private depthOf(value: unknown): number {
    if (typeof value !== 'object' || value === null) return 0;
    const inner = Object.values(value).map((item) => this.depthOf(item));
    return 1 + Math.max(0, ...inner);
  }

  /** The keys of every object inside the value, lists included. */
  private keysIn(value: unknown): number {
    if (typeof value !== 'object' || value === null) return 0;
    const own = Array.isArray(value) ? 0 : Object.keys(value).length;
    return own + Object.values(value).reduce<number>((sum, item) => sum + this.keysIn(item), 0);
  }
}
