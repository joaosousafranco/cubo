import {
  EVENT_CONDITION_OPS,
  EVENT_OUTCOMES,
  EVENT_ROUNDS_PER_HOUR,
  EVENT_SECRET_PREFIX,
  MAX_EVENT_CONDITION_VALUE,
  MAX_EVENT_CONDITIONS,
  MAX_EVENT_FIELDS,
  MAX_EVENT_ROUNDS_PER_HOUR,
  MAX_EVENT_SOURCES,
  MAX_EVENT_TYPES,
  MIN_EVENT_ROUNDS_PER_HOUR,
} from './EventSources';

describe('EventSources', () => {
  it('keeps the limits the office checks an event trigger against', () => {
    // Arrange & Act
    const limits = {
      types: MAX_EVENT_TYPES,
      fields: MAX_EVENT_FIELDS,
      conditions: MAX_EVENT_CONDITIONS,
      value: MAX_EVENT_CONDITION_VALUE,
      ops: EVENT_CONDITION_OPS,
      sources: MAX_EVENT_SOURCES,
      rounds: [MIN_EVENT_ROUNDS_PER_HOUR, EVENT_ROUNDS_PER_HOUR, MAX_EVENT_ROUNDS_PER_HOUR],
      prefix: EVENT_SECRET_PREFIX,
    };

    // Assert
    expect(limits).toEqual({
      types: 20,
      fields: 30,
      conditions: 5,
      value: 200,
      ops: ['equals', 'contains'],
      sources: 50,
      rounds: [1, 12, 60],
      prefix: 'evs_',
    });
  });

  it('names the outcomes of an event', () => {
    // Arrange & Act & Assert
    expect(EVENT_OUTCOMES).toEqual([
      'round',
      'queued',
      'held',
      'noMatch',
      'paused',
      'duplicate',
      'refused',
      'lost',
    ]);
  });
});
