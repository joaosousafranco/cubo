import type { OfficeSnapshot, StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { type Pose, poseOf } from './LivingFloor';
import { type CardTone, type NameCard, nameCard } from './NameCard';

/**
 * Where a person stands, read the way the office reads their name card: at work, needing the user, done with their task
 * and waiting for its review, failed, queued or stopped, or with no task at all.
 */
export type SignState = CardTone | 'free';

/** Every state, in the order a legend lists them. */
export const SIGN_STATES: readonly SignState[] = ['work', 'hand', 'done', 'failed', 'quiet', 'free'];

/** A person's state, from their name card; nobody without one has a task. */
export const signStateOf = (card: NameCard | undefined): SignState => card?.tone ?? 'free';

/** What someone at work can be seen doing, in the order a legend lists them; thinking shows as plain work. */
export const WORK_POSES = ['typing', 'reading', 'running', 'browsing'] as const;

export type WorkPose = (typeof WORK_POSES)[number];

const isWorkPose = (pose: Pose | undefined): pose is WorkPose => WORK_POSES.some((each) => each === pose);

/** What the sign beside a person's portrait shows: what they are doing at work, or else where they stand. */
export type WorkSignKind = WorkPose | SignState;

/** The sign beside a person's portrait: its kind, the state it is tinted by, and their pose at work, if any. */
export type WorkSign = { readonly kind: WorkSignKind; readonly state: SignState; readonly pose?: Pose };

/** The sign's kind: at work, what they are seen doing; otherwise, and while they think, their state's own sign. */
export const signKindOf = (state: SignState, pose: Pose | undefined): WorkSignKind =>
  state === 'work' && isWorkPose(pose) ? pose : state;

/** The sign beside a person, the same in every look of the floor. */
export function workSign(snapshot: OfficeSnapshot, person: StaffMemberView): WorkSign {
  const state = signStateOf(nameCard(snapshot, person));
  const pose = poseOf(snapshot, person);
  const kind = signKindOf(state, pose);
  return state === 'work' && pose !== undefined ? { kind, state, pose } : { kind, state };
}
