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
    const { depth, keys } = this.measure(parsed);
    if (depth > MAX_EVENT_DEPTH) return Fail(new EventRefusedFailure('too-deep'));
    if (!this.isFields(parsed)) return Fail(new EventRefusedFailure('shape'));
    if (keys > MAX_EVENT_KEYS) return Fail(new EventRefusedFailure('too-many-keys'));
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

  /**
   * How deep the value nests (a flat object is one) and how many keys its objects hold, lists included. It walks with a list
   * of its own and stops once the depth passes the limit, so a body of nothing but brackets cannot overflow the stack.
   */
  private measure(value: unknown): { depth: number; keys: number } {
    let depth = 0;
    let keys = 0;
    const pending: { value: unknown; depth: number }[] = [{ value, depth: 1 }];
    for (let at = pending.pop(); at; at = pending.pop()) {
      if (typeof at.value !== 'object' || at.value === null) continue;
      depth = Math.max(depth, at.depth);
      if (depth > MAX_EVENT_DEPTH) break;
      if (!Array.isArray(at.value)) keys += Object.keys(at.value).length;
      for (const item of Object.values(at.value))
        pending.push({ value: item, depth: at.depth + 1 });
    }
    return { depth, keys };
  }
}
