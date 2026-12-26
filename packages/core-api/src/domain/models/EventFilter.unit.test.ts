import type { EventTrigger } from '@cubo/contract/kernel/EventSources';
import { EventFilter } from './EventFilter';
import type { IncomingEvent } from './IncomingEvent';

const filter = new EventFilter();

const trigger = (more: Partial<EventTrigger> = {}): EventTrigger => ({
  sourceId: 's1',
  types: ['issue.opened'],
  ...more,
});

const event = (more: Partial<IncomingEvent> = {}): IncomingEvent => ({
  sourceId: 's1',
  type: 'issue.opened',
  id: 'e1',
  receivedAt: '2026-12-11T10:00:00.000Z',
  size: 10,
  ...more,
});

describe('EventFilter', () => {
  it('matches an event of a listed type when the trigger has no condition', () => {
    // Arrange & Act
    const result = [
      filter.matches(trigger(), event()),
      filter.matches(trigger(), event({ type: 'pr.merged' })),
      filter.matches(trigger({ conditions: [] }), event()),
    ];

    // Assert
    expect(result).toEqual([true, false, true]);
  });

  it.each([
    ['equals the whole text', 'equals', 'bug', { label: 'bug' }, true],
    ['equals needs the whole text', 'equals', 'bug', { label: 'bug report' }, false],
    ['equals is exact in case', 'equals', 'bug', { label: 'Bug' }, false],
    ['contains finds a part', 'contains', 'ug r', { label: 'bug report' }, true],
    ['contains is exact in case', 'contains', 'BUG', { label: 'bug report' }, false],
    ['contains misses a text that is not there', 'contains', 'docs', { label: 'bug' }, false],
    ['a number is read as its text', 'equals', '3', { label: 3 }, true],
    ['a boolean is read as its text', 'equals', 'true', { label: true }, true],
    ['a list is not a text', 'contains', 'bug', { label: ['bug'] }, false],
    ['an object is not a text', 'equals', '[object Object]', { label: {} }, false],
    ['null is not a text', 'equals', 'null', { label: null }, false],
    ['a missing field never matches', 'equals', 'bug', { other: 'bug' }, false],
  ] as const)('a condition that %s', (_name, op, value, data, expected) => {
    // Arrange
    const on = trigger({ conditions: [{ field: 'label', op, value }] });

    // Act
    const result = filter.matches(on, event({ data }));

    // Assert
    expect(result).toBe(expected);
  });

  it('does not match an event with no data when a condition is set', () => {
    // Arrange
    const on = trigger({ conditions: [{ field: 'label', op: 'equals', value: 'bug' }] });

    // Act
    const result = filter.matches(on, event());

    // Assert
    expect(result).toBe(false);
  });

  it('needs every condition to hold', () => {
    // Arrange
    const on = trigger({
      conditions: [
        { field: 'label', op: 'equals', value: 'bug' },
        { field: 'priority', op: 'contains', value: 'hi' },
      ],
    });

    // Act
    const result = [
      filter.matches(on, event({ data: { label: 'bug', priority: 'high' } })),
      filter.matches(on, event({ data: { label: 'bug', priority: 'low' } })),
      filter.matches(on, event({ data: { label: 'docs', priority: 'high' } })),
    ];

    // Assert
    expect(result).toEqual([true, false, false]);
  });

  it('still needs the type when the conditions hold', () => {
    // Arrange
    const on = trigger({ conditions: [{ field: 'label', op: 'equals', value: 'bug' }] });

    // Act
    const result = filter.matches(on, event({ type: 'pr.merged', data: { label: 'bug' } }));

    // Assert
    expect(result).toBe(false);
  });

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'reads nothing inherited for a condition on %s (TM-31a)',
    (field) => {
      // Arrange
      const on = trigger({ conditions: [{ field, op: 'contains', value: '' }] });

      // Act
      const result = filter.matches(on, event({ data: { label: 'bug' } }));

      // Assert
      expect(result).toBe(false);
    },
  );

  it('matches an own field named like an inherited one', () => {
    // Arrange
    const data = JSON.parse('{"constructor":"x"}') as Record<string, unknown>;
    const on = trigger({ conditions: [{ field: 'constructor', op: 'equals', value: 'x' }] });

    // Act
    const result = filter.matches(on, event({ data }));

    // Assert
    expect(result).toBe(true);
  });
});
