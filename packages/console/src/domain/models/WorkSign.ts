import type { Pose } from './LivingFloor';
import type { CardTone } from './NameCard.types';

/**
 * Where a person stands, read the way the office reads their name card: at work, needing the user, done with their task
 * and waiting for its review, failed, queued or stopped, or with no task at all.
 */
export type SignState = CardTone | 'free';

/** Every state, in the order a legend lists them. */
export const SIGN_STATES: readonly SignState[] = [
  'work',
  'hand',
  'done',
  'failed',
  'quiet',
  'free',
];

/** What someone at work can be seen doing, in the order a legend lists them; thinking shows as plain work. */
export const WORK_POSES = ['typing', 'reading', 'running', 'browsing'] as const;

export type WorkPose = (typeof WORK_POSES)[number];

/** What the sign beside a person's portrait shows: what they are doing at work, or else where they stand. */
export type WorkSignKind = WorkPose | SignState;

/** The sign beside a person's portrait: its kind, the state it is tinted by, and their pose at work, if any. */
export type WorkSign = {
  readonly kind: WorkSignKind;
  readonly state: SignState;
  readonly pose?: Pose;
};
