import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import type { LeadEntry } from '@cubo/contract/kernel/Lead';

import type { OfficeSelectors } from './OfficeSelectors';

/** The most entries a seat's history shows. */
export const SEAT_HISTORY = 6;

/** Who sits at a floor's head desk, and what the seat did. */
export class FloorLeads {
  constructor(private readonly selectors: OfficeSelectors) {}

  /** The floor's lead, while they still work on the floor. */
  leadOf(snapshot: OfficeSnapshot, floorId: string): StaffMemberView | undefined {
    const person = this.selectors.personById(
      snapshot,
      this.selectors.floorById(snapshot, floorId)?.lead?.staffId,
    );
    return person?.floorId === floorId ? person : undefined;
  }

  /** Whether a person sits at their floor's head desk. */
  isLead(snapshot: OfficeSnapshot, person: StaffMemberView): boolean {
    return this.leadOf(snapshot, person.floorId)?.id === person.id;
  }

  /** The head desk a person sits at: the floor's name and since when; nothing when they do not lead it. */
  seatOf(
    snapshot: OfficeSnapshot,
    person: StaffMemberView,
  ): { readonly floorName: string; readonly since: string } | undefined {
    const floor = this.selectors.floorById(snapshot, person.floorId);
    return floor?.lead?.staffId === person.id
      ? { floorName: floor.name, since: floor.lead.since }
      : undefined;
  }

  /** What the floor's seat did lately, newest first, whoever sat there. */
  seatHistory(snapshot: OfficeSnapshot, floorId: string, limit = SEAT_HISTORY): LeadEntry[] {
    return snapshot.leadLog.filter((entry) => entry.floorId === floorId).slice(0, limit);
  }
}
