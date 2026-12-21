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
    const { autoHire, ...rest } = { ...floor.staffing, ...staffing };
    return Ok({
      ...floor,
      staffing: { ...rest, ...(autoHire === null || autoHire === undefined ? {} : { autoHire }) },
    });
  }
}
