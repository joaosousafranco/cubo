import type { OfficeSnapshot, StaffMemberView } from '#shared/contract/OfficeSnapshot';
import type { LeadEntry } from '#shared/kernel/Lead';

import { floorById, personById } from './Selectors';

/** The most entries a seat's history shows. */
export const SEAT_HISTORY = 6;

/** The floor's lead, while they still work on the floor. */
export function leadOf(snapshot: OfficeSnapshot, floorId: string): StaffMemberView | undefined {
  const person = personById(snapshot, floorById(snapshot, floorId)?.lead?.staffId);
  return person?.floorId === floorId ? person : undefined;
}

/** Whether a person sits at their floor's head desk. */
export function isLead(snapshot: OfficeSnapshot, person: StaffMemberView): boolean {
  return leadOf(snapshot, person.floorId)?.id === person.id;
}

/** The head desk a person sits at: the floor's name and since when; nothing when they do not lead it. */
export function seatOf(
  snapshot: OfficeSnapshot,
  person: StaffMemberView,
): { readonly floorName: string; readonly since: string } | undefined {
  const floor = floorById(snapshot, person.floorId);
  return floor?.lead?.staffId === person.id ? { floorName: floor.name, since: floor.lead.since } : undefined;
}

/** What the floor's seat did lately, newest first, whoever sat there. */
export function seatHistory(snapshot: OfficeSnapshot, floorId: string, limit = SEAT_HISTORY): LeadEntry[] {
  return snapshot.leadLog.filter((entry) => entry.floorId === floorId).slice(0, limit);
}
