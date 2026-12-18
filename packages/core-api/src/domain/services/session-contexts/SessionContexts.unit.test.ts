import { TestModels } from '../../../../test/TestModels';
import { SessionContexts } from './SessionContexts';

const models = new TestModels();

const record = {
  at: '2026-12-16T10:00:00.000Z',
  reason: 'mid-turn',
  before: 210_000,
  after: 40_000,
} as const;

describe('SessionContexts', () => {
  it('keeps each session’s usage, compacting mark and compactions', () => {
    // Arrange
    const contexts = new SessionContexts(models.compaction);

    // Act
    const kept = [
      contexts.apply('chat-1', { type: 'usage', usage: { used: 10, size: 100 } }),
      contexts.apply('chat-1', { type: 'compacting', active: true }),
      contexts.apply('chat-1', { type: 'compaction', record }),
    ];
    const during = contexts.of('chat-1');
    contexts.apply('chat-1', { type: 'compacting', active: false });

    // Assert
    expect({ kept, during, after: contexts.of('chat-1'), other: contexts.of('chat-2') }).toEqual({
      kept: [true, true, true],
      during: { usage: { used: 10, size: 100 }, compacting: true, compactions: [record] },
      after: { usage: { used: 10, size: 100 }, compactions: [record] },
      other: {},
    });
  });

  it('leaves other activities alone', () => {
    // Arrange
    const contexts = new SessionContexts(models.compaction);

    // Act
    const kept = contexts.apply('chat-1', { type: 'title', title: 'Refunds' });

    // Assert
    expect({ kept, context: contexts.of('chat-1') }).toEqual({ kept: false, context: {} });
  });

  it('forgets the compacting mark when the session closes, the usage when it starts over, and all when it goes', () => {
    // Arrange
    const contexts = new SessionContexts(models.compaction);
    for (const id of ['a', 'b', 'c']) {
      contexts.apply(id, { type: 'usage', usage: { used: 10, size: 100 } });
      contexts.apply(id, { type: 'compacting', active: true });
      contexts.apply(id, { type: 'compaction', record });
    }

    // Act
    contexts.closed('a');
    contexts.startedOver('b');
    contexts.remove('c');

    // Assert
    expect([contexts.of('a'), contexts.of('b'), contexts.of('c')]).toEqual([
      { usage: { used: 10, size: 100 }, compactions: [record] },
      { compacting: true, compactions: [record] },
      {},
    ]);
  });
});
