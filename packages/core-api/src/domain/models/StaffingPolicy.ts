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
/** A change to a floor's staffing; `autoHire: null` hands the choice back to the office. */
export type StaffingChanges = Omit<FloorStaffing, 'autoHire'> & {
  readonly autoHire?: boolean | null;
};
