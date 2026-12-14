import type { LeadEntry } from '#shared/kernel/Lead';

import { aFloor, aPerson, aSnapshot } from '../../test/fixtures';
import { isLead, leadOf, SEAT_HISTORY, seatHistory, seatOf } from './Lead';
import { departmentGroups, loungeOf } from './Selectors';

const SEAT = { staffId: 'staff-2', since: '2026-12-01T10:00:00.000Z' };
const RUI = aPerson({ id: 'staff-2', name: 'Rui' });
const SNAPSHOT = aSnapshot({
  floors: [aFloor({ lead: SEAT }), aFloor({ id: 'floor-2', lead: { ...SEAT, staffId: 'staff-3' } })],
  staff: [aPerson(), RUI, aPerson({ id: 'staff-3', name: 'Eva' })],
});

const entry = (index: number, floorId = 'floor-1'): LeadEntry => ({
  id: `e-${index}`,
  floorId,
  at: '2026-12-01T10:00:00.000Z',
  kind: 'gave',
  leadId: 'staff-2',
  leadName: 'Rui',
});

describe('Lead', () => {
  it('finds the floor’s lead while they still work there', () => {
    // Act
    const found = {
      lead: leadOf(SNAPSHOT, 'floor-1')?.name,
      elsewhere: leadOf(SNAPSHOT, 'floor-2'),
      none: leadOf(SNAPSHOT, 'floor-9'),
      rui: isLead(SNAPSHOT, RUI),
      ada: isLead(SNAPSHOT, aPerson()),
      seat: seatOf(SNAPSHOT, RUI),
      noSeat: seatOf(SNAPSHOT, aPerson()),
      lost: seatOf(SNAPSHOT, aPerson({ floorId: 'gone' })),
    };

    // Assert
    expect(found).toEqual({
      lead: 'Rui',
      elsewhere: undefined,
      none: undefined,
      rui: true,
      ada: false,
      seat: { floorName: 'orders-api', since: SEAT.since },
      noSeat: undefined,
      lost: undefined,
    });
  });

  it('shows the floor’s own seat history, newest first, at most a few', () => {
    // Arrange
    const leadLog = [entry(0, 'floor-2'), ...Array.from({ length: SEAT_HISTORY + 1 }, (_, index) => entry(index + 1))];

    // Act
    const history = seatHistory({ ...SNAPSHOT, leadLog }, 'floor-1');

    // Assert
    expect(history.map((each) => each.id)).toEqual(['e-1', 'e-2', 'e-3', 'e-4', 'e-5', 'e-6']);
  });

  it('seats the lead first in their department, and keeps them out of the lounge', () => {
    // Act
    const [group] = departmentGroups(SNAPSHOT, SNAPSHOT.floors[0]!);
    const lounge = loungeOf(SNAPSHOT, 'floor-1');

    // Assert
    expect({ desks: group?.staff.map((each) => each.name), lounge: lounge.map((each) => each.name) }).toEqual({
      desks: ['Rui', 'Ada', 'Eva'],
      lounge: ['Ada', 'Eva'],
    });
  });
});
