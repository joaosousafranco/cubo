import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Floor } from './Floor';
import { InvalidFloorFailure } from './InvalidFloorFailure';
import {
  DEFAULT_RELEASE_HOURS,
  MAX_RELEASE_HOURS,
  MIN_RELEASE_HOURS,
  type StaffingChanges,
  type StaffingPolicy,
} from './StaffingPolicy';

const HOUR_MS = 60 * 60 * 1000;

/** A floor's staffing policy: whether it hires on its own and when it lets people go. */
@Injectable()
export class StaffingPolicies {
  staffingPolicy(floor: Floor): StaffingPolicy {
    const staffing = floor.staffing ?? {};
    return {
      release: staffing.release ?? true,
      releaseAfterHours: staffing.releaseAfterHours ?? DEFAULT_RELEASE_HOURS,
    };
  }

  /** Whether the floor hires when everyone of a type is working: its own choice, or the office's. */
  autoHireOn(floor: Floor, officeAutoHire: boolean): boolean {
    return floor.staffing?.autoHire ?? officeAutoHire;
  }

  setStaffing(floor: Floor, staffing: StaffingChanges): Result<Floor, InvalidFloorFailure> {
    const hours = staffing.releaseAfterHours;
    if (
      hours !== undefined &&
      (!Number.isInteger(hours) || hours < MIN_RELEASE_HOURS || hours > MAX_RELEASE_HOURS)
    ) {
      return Fail(
        new InvalidFloorFailure(
          `People are released after ${MIN_RELEASE_HOURS} to ${MAX_RELEASE_HOURS} whole hours without work.`,
        ),
      );
    }
    const { autoHire, ...rest } = { ...floor.staffing, ...staffing };
    return Ok({
      ...floor,
      staffing: { ...rest, ...(autoHire === null || autoHire === undefined ? {} : { autoHire }) },
    });
  }

  /** When someone without work since `since` leaves if nothing changes; nobody leaves while release is off. */
  releaseDue(policy: StaffingPolicy, since: string): string | undefined {
    if (!policy.release) return undefined;
    return new Date(Date.parse(since) + policy.releaseAfterHours * HOUR_MS).toISOString();
  }
}
