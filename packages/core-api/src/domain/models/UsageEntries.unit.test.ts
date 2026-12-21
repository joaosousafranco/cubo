import { TestModels } from '../../../test/TestModels';
import type { UsageTurn } from './UsageEntry';

const models = new TestModels();

const TURN: UsageTurn = {
  at: '2026-12-11T10:00:00.000Z',
  floorId: 'floor-1',
  subject: {
    kind: 'task',
    id: 'task-1',
    title: 'Fix it',
    agentTypeId: 'software-engineer',
    staffId: 'staff-1',
  },
  tokens: { input: 10, output: 5, cachedRead: 100, cachedWrite: 20, total: 135 },
  warm: false,
};

describe('UsageEntries', () => {
  it('adds turns to a subject’s day, counting what a warm cache would have read as sent again', () => {
    // Arrange
    const first = models.usageEntries.addTurn(undefined, TURN);

    // Act
    const second = models.usageEntries.addTurn(first, {
      ...TURN,
      warm: true,
      subject: { ...TURN.subject, title: 'Fix it now' },
    });

    // Assert
    expect(second).toEqual({
      day: models.usageEntries.localDay(TURN.at),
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
    const day = models.usageEntries.localDay(at);

    // Assert
    expect({ day, key: models.usageEntries.entryKey(day, { kind: 'chat', id: 'c-1' }) }).toEqual({
      day: '2026-01-05',
      key: '2026-01-05|chat|c-1',
    });
  });

  it('keeps one row per model on a day, and adds up the turns of the same model', () => {
    // Arrange
    const opus = { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' };
    const sonnet = { harnessId: 'claude-code', modelId: 'sonnet' };
    const day = models.usageEntries.localDay(TURN.at);

    // Act
    const keys = [
      models.usageEntries.entryKey(day, TURN.subject, opus),
      models.usageEntries.entryKey(day, TURN.subject, sonnet),
      models.usageEntries.entryKey(day, TURN.subject, { harnessId: 'claude-code' }),
      models.usageEntries.entryKey(day, TURN.subject),
    ];
    const first = models.usageEntries.addTurn(undefined, { ...TURN, run: opus });
    const second = models.usageEntries.addTurn(first, { ...TURN, run: opus });

    // Assert
    expect(new Set(keys).size).toBe(4);
    expect(second).toEqual(expect.objectContaining({ ...opus, turns: 2, total: 270 }));
    expect(models.usageEntries.addTurn(undefined, { ...TURN, run: { harnessId: 'h' } })).toEqual(
      expect.objectContaining({ harnessId: 'h' }),
    );
  });
});
