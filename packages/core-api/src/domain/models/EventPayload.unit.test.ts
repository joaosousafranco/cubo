import { EventPayload } from './EventPayload';
import { EventRefusedFailure } from './EventRefusedFailure';

const payload = new EventPayload();
const NOW = '2026-12-25T10:07:00.000Z';
const read = (value: unknown) =>
  payload.read(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)), 's1', NOW);
const nested = (depth: number): unknown => (depth <= 1 ? {} : { next: nested(depth - 1) });

describe('EventPayload', () => {
  describe('happy path', () => {
    it('reads the fields of an event and stamps where and when it arrived', () => {
      // Arrange
      const body = {
        type: 'issue.opened',
        id: '4512',
        occurredAt: '2026-12-25T10:06:58Z',
        summary: 'Login page fails',
        data: { label: 'bug' },
      };

      // Act
      const [event, failure] = read(body);

      // Assert
      expect({ event, failure }).toEqual({
        event: {
          sourceId: 's1',
          type: 'issue.opened',
          id: '4512',
          receivedAt: NOW,
          size: JSON.stringify(body).length,
          occurredAt: '2026-12-25T10:06:58Z',
          summary: 'Login page fails',
          data: { label: 'bug' },
        },
        failure: undefined,
      });
    });

    it('needs only a type and an id', () => {
      // Arrange & Act
      const [event] = read({ type: 'ping', id: '1' });

      // Assert
      expect(event).toEqual({
        sourceId: 's1',
        type: 'ping',
        id: '1',
        receivedAt: NOW,
        size: 24,
      });
    });

    it('takes an object nested to ten levels and 200 keys', () => {
      // Arrange
      const keys = Object.fromEntries(Array.from({ length: 196 }, (_, i) => [`k${i}`, i]));

      // Act
      const [deep] = read({ type: 't', id: '1', data: nested(8) });
      const [wide] = read({ type: 't', id: '1', data: keys });

      // Assert
      expect([deep?.type, wide?.type]).toEqual(['t', 't']);
    });
  });

  describe('error handling', () => {
    it.each([
      ['no type', { id: '1' }],
      ['no id', { type: 't' }],
      ['an empty type', { type: '', id: '1' }],
      ['a type over 100 characters', { type: 't'.repeat(101), id: '1' }],
      ['an id over 200 characters', { type: 't', id: 'i'.repeat(201) }],
      ['a type that is not text', { type: 4, id: '1' }],
      ['an occurredAt that is not a time', { type: 't', id: '1', occurredAt: 'soon' }],
      ['an occurredAt that is not text', { type: 't', id: '1', occurredAt: 4 }],
      ['a summary that is not text', { type: 't', id: '1', summary: 4 }],
      ['data that is a list', { type: 't', id: '1', data: [1] }],
      ['data that is text', { type: 't', id: '1', data: 'x' }],
      ['data that is null', { type: 't', id: '1', data: null }],
    ])('refuses an event with %s', (_name, body) => {
      // Arrange & Act
      const [, failure] = read(body);

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('shape'));
    });

    it.each([
      ['not JSON', 'not json'],
      ['a list', '[1]'],
      ['null', 'null'],
      ['a number', '4'],
      ['invalid UTF-8', Buffer.from([0x7b, 0xff, 0x7d])],
    ])('refuses a body that is %s', (_name, body) => {
      // Arrange & Act
      const bytes = typeof body === 'string' ? Buffer.from(body) : body;
      const [, failure] = payload.read(bytes, 's1', NOW);

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('shape'));
    });

    it.each([
      ['a list', `${'['.repeat(32 * 1024)}${']'.repeat(32 * 1024)}`],
      [
        'a data field',
        `{"type":"t","id":"1","data":{"a":${'['.repeat(30 * 1024)}${']'.repeat(30 * 1024)}}}`,
      ],
    ])(
      'refuses %s nested to the size limit as too deep, without overflowing the stack',
      (_, body) => {
        // Arrange & Act
        const [, failure] = payload.read(Buffer.from(body), 's1', NOW);

        // Assert
        expect(failure).toEqual(new EventRefusedFailure('too-deep'));
      },
    );

    it('refuses JSON nested more than ten levels deep', () => {
      // Arrange & Act
      const [, failure] = read({ type: 't', id: '1', data: nested(10) });

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('too-deep'));
    });

    it('refuses JSON with more than 200 keys', () => {
      // Arrange
      const keys = Object.fromEntries(Array.from({ length: 199 }, (_, i) => [`k${i}`, i]));

      // Act
      const [, failure] = read({ type: 't', id: '1', data: keys });

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('too-many-keys'));
    });

    it('counts the keys of objects inside lists', () => {
      // Arrange
      const keys = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));

      // Act
      const [, failure] = read({ type: 't', id: '1', data: { list: [keys, keys] } });

      // Assert
      expect(failure).toEqual(new EventRefusedFailure('too-many-keys'));
    });
  });
});
