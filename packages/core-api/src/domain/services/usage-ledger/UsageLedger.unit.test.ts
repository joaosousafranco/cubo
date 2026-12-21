import { InMemoryUsageStore } from '../../../../test/InMemoryUsageStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents } from '../../../../test/TestSystem';
import type { UsageTurn } from '../../models/UsageEntry';
import { UsageLedger } from './UsageLedger';

const models = new TestModels();

const TOKENS = { input: 10, output: 5, cachedRead: 0, cachedWrite: 0, total: 15 };

const turn = (overrides: Partial<Omit<UsageTurn, 'at'>> = {}): Omit<UsageTurn, 'at'> => ({
  floorId: 'floor-1',
  subject: {
    kind: 'task',
    id: 'task-1',
    title: 'Fix it',
    agentTypeId: 'software-engineer',
    staffId: 'staff-1',
  },
  tokens: TOKENS,
  warm: false,
  ...overrides,
});

function aLedger() {
  const store = new InMemoryUsageStore();
  const clock = new FixedClock();
  const events = new RecordingEvents();
  return {
    ledger: new UsageLedger(store, clock, events, models.usageEntries, models.usageReport),
    store,
    clock,
    events,
  };
}

describe('UsageLedger', () => {
  it('records each turn, keeps it, and tells the office', () => {
    // Arrange
    const { ledger, store, events } = aLedger();

    // Act
    ledger.record(turn());
    ledger.record(turn({ warm: true }));

    // Assert
    expect({ saved: store.saved, changes: events.ofType('office.changed').length }).toEqual({
      saved: [expect.objectContaining({ turns: 2, total: 30, resent: 10 })],
      changes: 2,
    });
  });

  it('counts the office’s compactions on the subject’s day, and what they freed when the size after is known', () => {
    // Arrange
    const { ledger, store, events } = aLedger();
    const { subject, floorId } = turn();
    const at = '2026-12-11T10:00:00.000Z';

    // Act
    ledger.recordCompaction({
      floorId,
      subject,
      record: { at, reason: 'between-turns', before: 360_000, after: 50_000 },
    });
    ledger.record(turn());
    ledger.recordCompaction({
      floorId,
      subject,
      record: { at, reason: 'mid-turn', before: 200_000, after: 50_000 },
    });
    ledger.recordCompaction({
      floorId,
      subject,
      record: { at, reason: 'mid-turn', before: 210_000 },
    });

    // Assert
    expect({ saved: store.saved, changes: events.ofType('office.changed').length }).toEqual({
      saved: [expect.objectContaining({ turns: 1, total: 15, compactions: 3, freed: 460_000 })],
      changes: 4,
    });
  });

  it('adds up the compactions and what they freed in the report, in all and by person and type', () => {
    // Arrange
    const { ledger } = aLedger();
    const { subject, floorId } = turn();
    const record = {
      at: '2026-12-11T10:00:00.000Z',
      reason: 'mid-turn',
      before: 360_000,
      after: 50_000,
    } as const;
    ledger.record(turn());
    ledger.record(turn({ subject: { ...subject, id: 'task-2', staffId: 'staff-2' } }));
    ledger.recordCompaction({ floorId, subject, record });
    ledger.recordCompaction({ floorId, subject, record });

    // Act
    const report = ledger.report({ period: 'week' }, []);

    // Assert
    expect({
      all: [report.compactions, report.freed],
      people: report.people.map((row) => [row.staffId, row.compactions, row.freed]),
      types: report.types.map((row) => [row.agentTypeId, row.compactions, row.freed]),
      tasks: report.tasks.map((row) => [row.taskId, row.compactions, row.freed]),
    }).toEqual({
      all: [2, 620_000],
      people: [
        ['staff-1', 2, 620_000],
        ['staff-2', undefined, undefined],
      ],
      types: [['software-engineer', 2, 620_000]],
      tasks: [
        ['task-1', 2, 620_000],
        ['task-2', undefined, undefined],
      ],
    });
  });

  it('adds up today’s tokens by person and by floor', () => {
    // Arrange
    const { ledger, clock } = aLedger();
    ledger.record(turn());
    ledger.record(
      turn({ subject: { kind: 'chat', id: 'chat-1', title: 'Ask' }, floorId: 'floor-2' }),
    );
    clock.set('2026-12-09T10:00:00.000Z');
    ledger.record(turn());
    clock.set('2026-12-11T10:00:00.000Z');

    // Act
    const today = ledger.today();

    // Assert
    expect({ staff: [...today.staff], floors: [...today.floors] }).toEqual({
      staff: [['staff-1', 15]],
      floors: [
        ['floor-1', 15],
        ['floor-2', 15],
      ],
    });
  });

  it('reads what it kept, leaving out days older than it keeps', async () => {
    // Arrange
    const { ledger, store, clock } = aLedger();
    ledger.record(turn());
    clock.set('2025-01-01T10:00:00.000Z');
    ledger.record(turn({ subject: { kind: 'task', id: 'old', title: 'Old' } }));
    clock.set('2026-12-11T10:00:00.000Z');
    const reread = new UsageLedger(
      store,
      clock,
      new RecordingEvents(),
      models.usageEntries,
      models.usageReport,
    );

    // Act
    const [, failure] = await reread.load();

    // Assert
    expect({
      failure,
      report: reread.report({ period: 'year' }, []).total,
      day: models.usageEntries.localDay(clock.now()),
    }).toEqual({
      failure: undefined,
      report: 15,
      day: '2026-12-11',
    });
  });

  it('reports a ledger it cannot read', async () => {
    // Arrange
    const { ledger, store } = aLedger();
    store.failing = true;

    // Act
    const [, failure] = await ledger.load();

    // Assert
    expect(failure?.name).toBe('StorageFailure');
  });

  it('forgets a dropped floor’s entries', async () => {
    // Arrange
    const { ledger, store } = aLedger();
    ledger.record(turn());
    ledger.record(turn({ floorId: 'floor-2', subject: { ...turn().subject, id: 'task-2' } }));

    // Act
    ledger.dropFloor('floor-1');
    ledger.record(turn({ floorId: 'floor-2', subject: { ...turn().subject, id: 'task-2' } }));

    // Assert
    expect(store.saved).toEqual([expect.objectContaining({ floorId: 'floor-2', turns: 2 })]);
    expect(ledger.today().floors.has('floor-1')).toBe(false);
  });

  it('keeps a row per model, and files a compaction under the last run of its subject', () => {
    // Arrange
    const { ledger, store } = aLedger();
    const opus = { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' };
    const sonnet = { harnessId: 'claude-code', modelId: 'sonnet' };
    const record = {
      at: '2026-12-11T10:00:00.000Z',
      reason: 'mid-turn' as const,
      before: 100,
      after: 40,
    };

    // Act
    ledger.record(turn({ run: opus }));
    ledger.record(turn({ run: sonnet }));
    ledger.recordCompaction({ floorId: 'floor-1', subject: turn().subject, record });
    ledger.recordCompaction({
      floorId: 'floor-1',
      subject: { ...turn().subject, id: 'other' },
      record,
    });

    // Assert
    expect(store.saved).toEqual([
      expect.objectContaining({ modelId: 'opus', turns: 1 }),
      expect.objectContaining({ modelId: 'sonnet', turns: 1, compactions: 1, freed: 60 }),
      expect.objectContaining({
        subject: expect.objectContaining({ id: 'other' }),
        compactions: 1,
        turns: 0,
      }),
    ]);
  });

  it('loads rows saved with no harness next to rows with one', async () => {
    // Arrange
    const { ledger, store, clock } = aLedger();
    const day = models.usageEntries.localDay(clock.now());
    const base = {
      day,
      floorId: 'floor-1',
      subject: turn().subject,
      turns: 1,
      input: 1,
      output: 1,
      cachedRead: 0,
      cachedWrite: 0,
      total: 2,
      resent: 0,
    };
    store.saved = [
      base,
      { ...base, harnessId: 'claude-code', modelId: 'opus' },
      { ...base, harnessId: 'gemini' },
    ];

    // Act
    await ledger.load();

    // Assert
    expect(ledger.report({ period: 'week' }, []).total).toBe(6);
  });
});
