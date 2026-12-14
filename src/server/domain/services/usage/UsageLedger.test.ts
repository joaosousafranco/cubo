import { InMemoryUsageStore } from '../../../test/InMemoryUsageStore';
import { FixedClock, RecordingEvents } from '../../../test/TestSystem';
import type { UsageTurn } from '../../models/usage/UsageEntry';
import { localDay } from '../../models/usage/UsageEntry';
import { UsageLedger } from './UsageLedger';

const TOKENS = { input: 10, output: 5, cachedRead: 0, cachedWrite: 0, total: 15 };

const turn = (overrides: Partial<Omit<UsageTurn, 'at'>> = {}): Omit<UsageTurn, 'at'> => ({
  floorId: 'floor-1',
  subject: { kind: 'task', id: 'task-1', title: 'Fix it', agentTypeId: 'software-engineer', staffId: 'staff-1' },
  tokens: TOKENS,
  warm: false,
  ...overrides,
});

function aLedger() {
  const store = new InMemoryUsageStore();
  const clock = new FixedClock();
  const events = new RecordingEvents();
  return { ledger: new UsageLedger(store, clock, events), store, clock, events };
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

  it('adds up today’s tokens by person and by floor', () => {
    // Arrange
    const { ledger, clock } = aLedger();
    ledger.record(turn());
    ledger.record(turn({ subject: { kind: 'chat', id: 'chat-1', title: 'Ask' }, floorId: 'floor-2' }));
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
    const reread = new UsageLedger(store, clock, new RecordingEvents());

    // Act
    const [, failure] = await reread.load();

    // Assert
    expect({ failure, report: reread.report({ period: 'year' }, []).total, day: localDay(clock.now()) }).toEqual({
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
});
