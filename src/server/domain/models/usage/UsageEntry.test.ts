import { addTurn, entryKey, localDay, type UsageTurn } from './UsageEntry';

const TURN: UsageTurn = {
  at: '2026-12-11T10:00:00.000Z',
  floorId: 'floor-1',
  subject: { kind: 'task', id: 'task-1', title: 'Fix it', agentTypeId: 'software-engineer', staffId: 'staff-1' },
  tokens: { input: 10, output: 5, cachedRead: 100, cachedWrite: 20, total: 135 },
  warm: false,
};

describe('UsageEntry', () => {
  it('adds turns to a subject’s day, counting what a warm cache would have read as sent again', () => {
    // Arrange
    const first = addTurn(undefined, TURN);

    // Act
    const second = addTurn(first, { ...TURN, warm: true, subject: { ...TURN.subject, title: 'Fix it now' } });

    // Assert
    expect(second).toEqual({
      day: localDay(TURN.at),
      floorId: 'floor-1',
      subject: { ...TURN.subject, title: 'Fix it now' },
      turns: 2,
      input: 20,
      output: 10,
      cachedRead: 200,
      cachedWrite: 40,
      total: 270,
      resent: 30,
    });
  });

  it('names a day as the local date, and keys entries by day and subject', () => {
    // Arrange
    const at = new Date(2026, 0, 5, 23, 30).toISOString();

    // Act
    const day = localDay(at);

    // Assert
    expect({ day, key: entryKey(day, { kind: 'chat', id: 'c-1' }) }).toEqual({
      day: '2026-01-05',
      key: '2026-01-05|chat|c-1',
    });
  });
});
