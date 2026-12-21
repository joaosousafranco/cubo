import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Floor } from './Floor';
import type { InvalidFloorFailure } from './InvalidFloorFailure';
import type { StaffingChanges } from './StaffingPolicy';

/** A floor's staffing policy: whether it hires on its own. */
@Injectable()
export class StaffingPolicies {
  /** Whether the floor hires when everyone of a type is working: its own choice, or the office's. */
  autoHireOn(floor: Floor, officeAutoHire: boolean): boolean {
    return floor.staffing?.autoHire ?? officeAutoHire;
  }

  setStaffing(floor: Floor, staffing: StaffingChanges): Result<Floor, InvalidFloorFailure> {
    // Only auto-hire is a floor's own choice: keys of settings that no longer exist are left behind.
    const autoHire = staffing.autoHire === undefined ? floor.staffing?.autoHire : staffing.autoHire;
    return Ok({
      ...floor,
      staffing: autoHire === null || autoHire === undefined ? {} : { autoHire },
    });
  }
}
