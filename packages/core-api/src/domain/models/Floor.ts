import type { AutonomyPreset, FloorAutonomy } from '@cubo/contract/kernel/Autonomy';
import type { DepartmentColor } from '@cubo/contract/kernel/DepartmentColor';
import type { FloorInterview } from '@cubo/contract/kernel/Interview';
import type { LeadSeat } from '@cubo/contract/kernel/Lead';
import type { FloorStaffing } from './StaffingPolicy';
import type { FloorGit } from './Worktree';

export type Department = {
  readonly id: string;
  readonly name: string;
  readonly color: DepartmentColor;
  readonly defaultAgentTypeId?: string;
  /** The floor director's own department: only the person at the head desk sits there. */
  readonly director?: true;
};

export type Floor = {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly departments: readonly Department[];
  readonly createdAt: string;
  /** Set on a git floor: each of its tasks works in a worktree of its own. */
  readonly git?: FloorGit;
  /** The floor's own staffing: automatic hiring and release. */
  readonly staffing?: FloorStaffing;
  /** The floor's autonomy dial; left out, the office's default run mode decides. */
  readonly autonomy?: FloorAutonomy;
  /** A preset for every agent of a type on this floor, ahead of the floor's dial: what their track record earned them. */
  readonly typeDials?: Readonly<Record<string, AutonomyPreset>>;
  /** The person at the head desk. */
  readonly lead?: LeadSeat;
  /** The onboarding interview: a new floor waits for it until the user sets the floor up from it or skips it. */
  readonly interview?: FloorInterview;
  /** Where the floor stands in the lift, from the ground up, once the user moved a floor; new floors go on top. */
  readonly position?: number;
  /** The office-wide agent types the user removed from this floor's library, by id; other floors keep them. */
  readonly hiddenTypes?: readonly string[];
  /** The office-wide skills the user removed from this floor's library, by id; other floors keep them. */
  readonly hiddenSkills?: readonly string[];
  /** Also writes the floor's library into the project, for agents run outside the office; left out, nothing is written there. */
  readonly libraryInProject?: true;
};
/** The name the floor director's department gets. */
export const DIRECTOR_DEPARTMENT = "Director's office";
