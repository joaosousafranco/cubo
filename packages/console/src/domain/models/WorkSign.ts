import { TASK_STATES } from '@cubo/contract/kernel/TaskStates';

import type { PersonState } from './OfficeSelectors';

/** Where a person stands, in the state every view names, as their name card reads it; or with no task at all. */
export type SignState = PersonState;

/** Every state, in the order a legend lists them. */
export const SIGN_STATES: readonly SignState[] = [...TASK_STATES, 'closed', 'noTask'];

/** What someone at work can be seen doing, in the order a legend lists them; thinking shows as plain work. */
export const WORK_POSES = ['typing', 'reading', 'running', 'browsing', 'watching'] as const;

export type WorkPose = (typeof WORK_POSES)[number];

/** What the sign beside a person's portrait shows: what they are doing at work, or else where they stand. */
export type WorkSignKind = WorkPose | SignState;

/** The sign beside a person's portrait: its kind (what they do at work, or their state) and the state it is tinted by. */
export type WorkSign = {
  readonly kind: WorkSignKind;
  readonly state: SignState;
};
