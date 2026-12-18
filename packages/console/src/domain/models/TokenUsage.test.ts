import { aSnapshot, aTask } from '../../../test/fixtures';
import { TokenUsage } from './TokenUsage';

describe('TokenUsage', () => {
  const tokenUsage = new TokenUsage();

  it.each([
    [950, 'en', '950'],
    [12_400, 'en', '12.4K'],
    [1_400_000, 'en', '1.4M'],
    [300_000, 'pt-PT', '300\u00a0mil'],
  ])('writes %d tokens in %s as %s', (tokens, language, expected) => {
    // Act
    const written = tokenUsage.formatTokens(tokens, language);

    // Assert
    expect(written).toBe(expected);
  });

  it('writes a share as a whole percentage', () => {
    // Act
    const written = tokenUsage.formatShare(0.426, 'en');

    // Assert
    expect(written).toBe('43%');
  });

  it('tells the change from the previous total, and none from nothing', () => {
    // Act
    const changes = [tokenUsage.changeFrom(100, 150), tokenUsage.changeFrom(0, 150)];

    // Assert
    expect(changes).toEqual([0.5, undefined]);
  });

  describe('usualRange', () => {
    it('takes the middle half of the finished tasks of a type', () => {
      // Arrange
      const closed = (id: string, tokens: number, agentTypeId = 'software-engineer') =>
        aTask({ id, status: 'closed', tokens, agentTypeId });
      const snapshot = aSnapshot({
        tasks: [
          closed('a', 100),
          closed('b', 400),
          closed('c', 200),
          closed('d', 300),
          closed('other', 9000, 'reviewer'),
          aTask({ id: 'open', status: 'working', tokens: 9000 }),
          aTask({ id: 'none', status: 'closed' }),
        ],
      });

      // Act
      const range = tokenUsage.usualRange(snapshot, 'software-engineer');

      // Assert
      expect(range).toEqual({ low: 200, high: 400 });
    });

    it('tells nothing until three have finished', () => {
      // Arrange
      const snapshot = aSnapshot({ tasks: [aTask({ status: 'closed', tokens: 100 })] });

      // Act
      const range = tokenUsage.usualRange(snapshot, 'software-engineer');

      // Assert
      expect(range).toBeUndefined();
    });
  });

  describe('usualOnFloor', () => {
    it('takes the middle half of the finished tasks on a floor, and tells nothing until three have finished', () => {
      // Arrange
      const closed = (id: string, tokens: number, floorId = 'floor-1') =>
        aTask({ id, status: 'closed', tokens, floorId });
      const snapshot = aSnapshot({
        tasks: [
          closed('a', 100),
          closed('b', 300),
          closed('c', 200),
          closed('far', 9000, 'floor-2'),
        ],
      });

      // Act
      const ranges = [
        tokenUsage.usualOnFloor(snapshot, 'floor-1'),
        tokenUsage.usualOnFloor(snapshot, 'floor-2'),
      ];

      // Assert
      expect(ranges).toEqual([{ low: 100, high: 300 }, undefined]);
    });
  });

  describe('slotQueue', () => {
    it('lists the queue oldest first, says who each goes to, and which starts when a slot frees', () => {
      // Arrange
      const snapshot = aSnapshot({
        tasks: [
          aTask({ id: 'running', staffId: 'staff-1', status: 'working' }),
          aTask({
            id: 'type',
            staffId: undefined,
            status: 'queued',
            createdAt: '2026-12-11T09:03:00.000Z',
          }),
          aTask({
            id: 'beside',
            staffId: 'staff-1',
            status: 'queued',
            createdAt: '2026-12-11T09:01:00.000Z',
          }),
          aTask({
            id: 'person',
            staffId: 'staff-2',
            status: 'queued',
            createdAt: '2026-12-11T09:02:00.000Z',
          }),
        ],
      });
      const full = { ...snapshot, settings: { ...snapshot.settings, maxWorking: 1 } };

      // Act
      const queue = tokenUsage.slotQueue(full);

      // Assert
      expect(queue.map(({ task, reason, next }) => [task.id, reason, next])).toEqual([
        ['beside', { kind: 'alongside', staffId: 'staff-1' }, false],
        ['person', { kind: 'person', staffId: 'staff-2' }, true],
        ['type', { kind: 'type', agentTypeId: 'software-engineer' }, false],
      ]);
    });

    it('marks none next while slots are free', () => {
      // Arrange
      const snapshot = aSnapshot({ tasks: [aTask({ staffId: undefined, status: 'queued' })] });

      // Act
      const queue = tokenUsage.slotQueue(snapshot);

      // Assert
      expect(queue.map((each) => each.next)).toEqual([false]);
    });
  });

  describe('bucketLabel', () => {
    it.each([
      ['day', 'en', 'Dec 7'],
      ['week', 'pt-PT', '7/12'],
      ['month', 'en', 'Dec 26'],
    ] as const)('names a %s bucket in %s', (by, language, expected) => {
      // Act
      const label = tokenUsage.bucketLabel('2026-12-07', by, language);

      // Assert
      expect(label).toBe(expected);
    });
  });
});
