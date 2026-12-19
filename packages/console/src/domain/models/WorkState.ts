/**
 * Where a task or a person stands, in one vocabulary for every surface: rows, badges, dots, signs, pills, the Tasks page,
 * the task flow, the floor bar and the switcher.
 */
export type WorkState =
  | 'needsYou'
  | 'failed'
  | 'starting'
  | 'working'
  | 'withColleagues'
  | 'queued'
  | 'toReview'
  | 'stopped'
  | 'cancelled'
  | 'closed'
  | 'free';

/** A task's state: never free; starting and closed only ever show on a task. */
export type TaskState = Exclude<WorkState, 'free'>;

/** A person's state: their most pressing task's, where starting reads as working; free with no open task. */
export type PersonState = Exclude<WorkState, 'starting' | 'closed'>;

/** The colour each state wears: one `--sign-*` token, the same in every look and theme; closed is muted. */
export type SignHue = 'hand' | 'failed' | 'work' | 'queued' | 'done' | 'stopped' | 'free';

export const STATE_HUE: Readonly<Record<WorkState, SignHue | 'muted'>> = {
  needsYou: 'hand',
  failed: 'failed',
  starting: 'work',
  working: 'work',
  withColleagues: 'work',
  queued: 'queued',
  toReview: 'done',
  stopped: 'stopped',
  cancelled: 'stopped',
  closed: 'muted',
  free: 'free',
};

/** How pressing each task state is, the most pressing first: a person reads as their most pressing task. */
export const STATE_RANK: Readonly<Record<TaskState, number>> = {
  needsYou: 1,
  failed: 2,
  starting: 3,
  working: 3,
  withColleagues: 3,
  queued: 4,
  toReview: 5,
  stopped: 6,
  cancelled: 6,
  closed: 7,
};

/** What a person reads as from the state of their current task: starting is working; a closed task leaves them free. */
export const PERSON_STATE: Readonly<Record<TaskState, PersonState>> = {
  needsYou: 'needsYou',
  failed: 'failed',
  starting: 'working',
  working: 'working',
  withColleagues: 'withColleagues',
  queued: 'queued',
  toReview: 'toReview',
  stopped: 'stopped',
  cancelled: 'cancelled',
  closed: 'free',
};

/** The states a legend lists, in priority order. */
export const LEGEND_STATES: readonly PersonState[] = [
  'needsYou',
  'failed',
  'working',
  'queued',
  'toReview',
  'stopped',
  'free',
];
