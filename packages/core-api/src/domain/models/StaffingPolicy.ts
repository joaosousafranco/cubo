/** What a floor sets for itself; what it leaves out follows the office. */
export type FloorStaffing = {
  /** Hire when everyone of an agent type is working. Left out, the office-wide setting holds. */
  readonly autoHire?: boolean;
  /**
   * @deprecated Stored by earlier offices, which let people go after some time without work; kept as stored so an earlier
   * build still finds it, and no longer read: people leave when their last task closes.
   */
  readonly release?: boolean;
  /** @deprecated As {@link FloorStaffing.release}. */
  readonly releaseAfterHours?: number;
};

/** A change to a floor's staffing; `autoHire: null` hands the choice back to the office. */
export type StaffingChanges = {
  readonly autoHire?: boolean | null;
};
