import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';

import type { LivingFloor, Pose } from './LivingFloor';
import type { NameCard } from './NameCard.types';
import type { NameCards } from './NameCards';
import {
  type SignState,
  WORK_POSES,
  type WorkPose,
  type WorkSign,
  type WorkSignKind,
} from './WorkSign';

/** The sign beside a person's portrait. */
export class WorkSigns {
  constructor(
    private readonly livingFloor: LivingFloor,
    private readonly nameCards: NameCards,
  ) {}

  /** The sign beside a person, the same in every look of the floor. */
  workSign(snapshot: OfficeSnapshot, person: StaffMemberView): WorkSign {
    const state = this.signStateOf(this.nameCards.nameCard(snapshot, person));
    const pose = this.livingFloor.poseOf(snapshot, person);
    const kind = this.signKindOf(state, pose);
    return state === 'working' && pose !== undefined ? { kind, state, pose } : { kind, state };
  }

  /** A person's state, from their name card; nobody without one has a task. */
  signStateOf(card: NameCard | undefined): SignState {
    return card?.state ?? 'noTask';
  }

  /** The sign's kind: at work, what they are seen doing; otherwise, and while they think, their state's own sign. */
  signKindOf(state: SignState, pose: Pose | undefined): WorkSignKind {
    return state === 'working' && this.isWorkPose(pose) ? pose : state;
  }

  private isWorkPose(pose: Pose | undefined): pose is WorkPose {
    return WORK_POSES.some((each) => each === pose);
  }
}
