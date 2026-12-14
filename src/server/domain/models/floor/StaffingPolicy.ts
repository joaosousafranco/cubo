import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Floor } from './Floor';
import { InvalidFloorFailure } from './failures/InvalidFloorFailure';

/** What a floor sets for itself; what it leaves out follows the office. */
export type FloorStaffing = {
  /** Hire when everyone of an agent type is working. Left out, the office-wide setting holds. */
  readonly autoHire?: boolean;
  /** Let people go after some time without work. On unless turned off. */
  readonly release?: boolean;
  readonly releaseAfterHours?: number;
};

/** How a floor lets people without work go. */
export type StaffingPolicy = {
  readonly release: boolean;
  readonly releaseAfterHours: number;
};

export const DEFAULT_RELEASE_HOURS = 48;
export const MIN_RELEASE_HOURS = 2;
export const MAX_RELEASE_HOURS = 24 * 90;

const HOUR_MS = 60 * 60 * 1000;

export function staffingPolicy(floor: Floor): StaffingPolicy {
  const staffing = floor.staffing ?? {};
  return {
    release: staffing.release ?? true,
    releaseAfterHours: staffing.releaseAfterHours ?? DEFAULT_RELEASE_HOURS,
  };
}

/** Whether the floor hires when everyone of a type is working: its own choice, or the office's. */
export function autoHireOn(floor: Floor, officeAutoHire: boolean): boolean {
  return floor.staffing?.autoHire ?? officeAutoHire;
}

/** A change to a floor's staffing; `autoHire: null` hands the choice back to the office. */
export type StaffingChanges = Omit<FloorStaffing, 'autoHire'> & { readonly autoHire?: boolean | null };

export function setStaffing(floor: Floor, staffing: StaffingChanges): Result<Floor, InvalidFloorFailure> {
  const hours = staffing.releaseAfterHours;
  if (hours !== undefined && (!Number.isInteger(hours) || hours < MIN_RELEASE_HOURS || hours > MAX_RELEASE_HOURS)) {
    return Fail(
      new InvalidFloorFailure(
        `People are released after ${MIN_RELEASE_HOURS} to ${MAX_RELEASE_HOURS} whole hours without work.`,
      ),
    );
  }
  const { autoHire, ...rest } = { ...floor.staffing, ...staffing };
  return Ok({ ...floor, staffing: { ...rest, ...(autoHire === null || autoHire === undefined ? {} : { autoHire }) } });
}

/** When someone without work since `since` leaves if nothing changes; nobody leaves while release is off. */
export function releaseDue(policy: StaffingPolicy, since: string): string | undefined {
  if (!policy.release) return undefined;
  return new Date(Date.parse(since) + policy.releaseAfterHours * HOUR_MS).toISOString();
}
