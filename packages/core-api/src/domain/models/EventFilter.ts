import type { EventCondition, EventTrigger } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
import type { IncomingEvent } from './IncomingEvent';

/**
 * Whether an event starts a round for an automation: its type is one the trigger lists, and every condition holds. A
 * condition reads one top-level field of the event's `data` as text, exactly as sent (case counts): it equals the value or
 * holds it. There is nothing more to a condition: no expression, no nested path.
 */
@Injectable()
export class EventFilter {
  matches(trigger: EventTrigger, event: IncomingEvent): boolean {
    return (
      trigger.types.includes(event.type) &&
      (trigger.conditions ?? []).every((condition) => this.holds(condition, event))
    );
  }

  private holds(condition: EventCondition, event: IncomingEvent): boolean {
    const text = this.textOf(event.data, condition.field);
    if (text === undefined) return false;
    return condition.op === 'equals' ? text === condition.value : text.includes(condition.value);
  }

  /** The field's text: only an own field of the data, and only a text, a number or a boolean. */
  private textOf(
    data: Readonly<Record<string, unknown>> | undefined,
    field: string,
  ): string | undefined {
    if (!data || !Object.hasOwn(data, field)) return undefined;
    const value = data[field];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : undefined;
  }
}
