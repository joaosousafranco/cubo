/** How a task's work ended: delivered (shipped, merged or accepted), kept as a branch, or dropped. */
export const TASK_OUTCOMES = ['delivered', 'kept', 'dropped'] as const;

export type TaskOutcome = (typeof TASK_OUTCOMES)[number];

/** How a packet ships: merged into its base, through a pull request the lead opens, or accepted as it is. */
export const SHIP_WAYS = ['merge', 'pullRequest', 'accept'] as const;

export type ShipWay = (typeof SHIP_WAYS)[number];

/** Why a file a task's copy and its floor both changed needs the user: overlapping lines, a deletion, or no lines to merge. */
export const CONFLICT_KINDS = ['lines', 'deleted', 'whole'] as const;

export type ConflictKind = (typeof CONFLICT_KINDS)[number];

/** The user's pick for such a file: the floor's version stays, or the task's replaces it. */
export const CONFLICT_PICKS = ['floor', 'task'] as const;

export type ConflictPick = (typeof CONFLICT_PICKS)[number];

/** Where a pull request stands, as its lead reported it. */
export const PULL_REQUEST_STATES = ['open', 'merged', 'closed'] as const;
export type PullRequestState = (typeof PULL_REQUEST_STATES)[number];

/** How the pull request's checks are doing. */
export const CHECK_STATES = ['pending', 'passing', 'failing'] as const;
export type CheckState = (typeof CHECK_STATES)[number];

/** How the first run of the base after the merge went: the work is delivered once it is green. */
export const NEXT_RUN_STATES = ['pending', 'green', 'red'] as const;
export type NextRunState = (typeof NEXT_RUN_STATES)[number];

/** What a task's lead last reported of its pull request with the office tool `delivery_report`. */
export type DeliveryReport = {
  readonly state: PullRequestState;
  readonly checks?: CheckState;
  readonly nextRun?: NextRunState;
  readonly reportedAt: string;
};
