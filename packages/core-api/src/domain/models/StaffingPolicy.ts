/** What a floor sets for itself; what it leaves out follows the office. */
export type FloorStaffing = {
  /** Hire when everyone of an agent type is working. Left out, the office-wide setting holds. */
  readonly autoHire?: boolean;
};

/** A change to a floor's staffing; `autoHire: null` hands the choice back to the office. */
export type StaffingChanges = {
  readonly autoHire?: boolean | null;
};
