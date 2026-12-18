import { ResponseSchemas } from './ResponseSchemas';

const schemas = new ResponseSchemas();

describe('ResponseSchemas', () => {
  describe('Behavior', () => {
    it.each([
      [
        { name: 'TaskNotFoundFailure', taskId: 't' },
        { name: 'TaskNotFoundFailure', taskId: 't' },
      ],
      [
        { error: { name: 'StorageFailure', message: 'disk' } },
        { name: 'StorageFailure', message: 'disk' },
      ],
      [{ error: { error: { name: 'Deep' } } }, { name: 'Deep' }],
      [{ error: 'plain text' }, undefined],
      ['plain text', undefined],
      [null, undefined],
      [new Error('boom'), undefined],
    ])('finds the failure in %j', (value, expected) => {
      // Act
      const view = schemas.failureViewIn(value);

      // Assert
      expect(view).toEqual(expected);
    });

    it.each([
      [{ type: 'snapshot', snapshot: {} }, true],
      [{ type: 'mystery' }, false],
      [
        {
          type: 'notice',
          notice: {
            kind: 'released',
            name: 'Rita',
            agentTypeId: 'x',
            id: 'n',
            at: 'now',
            read: false,
          },
        },
        true,
      ],
      [{ type: 'notice', notice: { kind: 'released' } }, false],
      [{ kind: 'snapshot' }, false],
      ['snapshot', false],
    ])('accepts %j as a server event: %s', (value, expected) => {
      // Act
      const accepted = schemas.serverEvent.safeParse(value).success;

      // Assert
      expect(accepted).toBe(expected);
    });

    it.each([
      [[{ kind: 'agent', id: 'e1', text: 'Hi', at: 'now' }], true],
      [[{ kind: 'agent' }], false],
      [[{ id: 'e1' }], false],
      [[3], false],
    ])('accepts %j as a transcript: %s', (value, expected) => {
      // Act
      const accepted = schemas.transcript.safeParse(value).success;

      // Assert
      expect(accepted).toBe(expected);
    });
  });
});
