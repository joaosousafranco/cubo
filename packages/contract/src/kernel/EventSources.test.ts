import {
  EVENT_OUTCOMES,
  EVENT_ROUNDS_PER_HOUR,
  EVENT_SECRET_PREFIX,
  MAX_EVENT_FIELDS,
  MAX_EVENT_SOURCES,
  MAX_EVENT_TYPES,
} from './EventSources';

describe('EventSources', () => {
  it('keeps the limits the office checks an event trigger against', () => {
    // Arrange & Act
    const limits = {
      types: MAX_EVENT_TYPES,
      fields: MAX_EVENT_FIELDS,
      sources: MAX_EVENT_SOURCES,
      rounds: EVENT_ROUNDS_PER_HOUR,
      prefix: EVENT_SECRET_PREFIX,
    };

    // Assert
    expect(limits).toEqual({ types: 20, fields: 30, sources: 50, rounds: 12, prefix: 'evs_' });
  });

  it('names the outcomes of an event', () => {
    // Arrange & Act & Assert
    expect(EVENT_OUTCOMES).toEqual([
      'round',
      'queued',
      'noMatch',
      'paused',
      'duplicate',
      'refused',
      'lost',
    ]);
  });
});
