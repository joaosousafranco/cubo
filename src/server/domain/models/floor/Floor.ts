import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AutonomyPreset, FloorAutonomy } from '#shared/kernel/Autonomy';
import { DEPARTMENT_COLORS, type DepartmentColor } from '#shared/kernel/DepartmentColor';
import type { FloorInterview } from '#shared/kernel/Interview';
import type { LeadSeat } from '#shared/kernel/Lead';

import type { FloorGit } from '../workspace/Worktree';
import { DepartmentHasStaffFailure } from './failures/DepartmentHasStaffFailure';
import { DepartmentNameTakenFailure } from './failures/DepartmentNameTakenFailure';
import { DepartmentNotFoundFailure } from './failures/DepartmentNotFoundFailure';
import { FloorNotFoundFailure } from './failures/FloorNotFoundFailure';
import { InvalidDepartmentNameFailure } from './failures/InvalidDepartmentNameFailure';
import { InvalidFloorFailure } from './failures/InvalidFloorFailure';
import type { FloorStaffing } from './StaffingPolicy';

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
};

const MAX_DEPARTMENT_NAME = 40;
const MAX_FLOOR_NAME = 60;

const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/]|\\\\)/;

export function createFloor(input: {
  id: string;
  path: string;
  name?: string;
  now: string;
}): Result<Floor, InvalidFloorFailure> {
  const path = input.path.trim();
  if (path.length === 0) {
    return Fail(new InvalidFloorFailure('A floor needs a folder.'));
  }
  if (!ABSOLUTE_PATH.test(path)) {
    return Fail(new InvalidFloorFailure('A floor needs an absolute folder path.'));
  }
  const name = input.name?.trim() || folderName(path);
  return Ok({ id: input.id, name, path, departments: [], createdAt: input.now, interview: { state: 'pending' } });
}

export function renameFloor(floor: Floor, rawName: string): Result<Floor, InvalidFloorFailure> {
  const name = rawName.trim();
  if (name.length === 0 || name.length > MAX_FLOOR_NAME) {
    return Fail(new InvalidFloorFailure(`A floor name has 1 to ${MAX_FLOOR_NAME} characters.`));
  }
  return Ok({ ...floor, name });
}

function folderName(path: string): string {
  const segments = path.split(/[\\/]+/).filter((segment) => segment.length > 0);
  return segments.at(-1) ?? path;
}

/** The floors as the lift shows them, ground floor first: by the place the user gave them, then as they were opened. */
export function inLiftOrder<T extends Pick<Floor, 'position'>>(floors: readonly T[]): T[] {
  return [...floors].sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER));
}

/**
 * Moves a floor to another level of the lift (0 is the ground floor) and numbers every floor by its new place; it
 * gives back the floors whose place changed. A level past the top puts the floor on top.
 */
export function moveFloor(
  floors: readonly Floor[],
  floorId: string,
  to: number,
): Result<readonly Floor[], FloorNotFoundFailure> {
  const ordered = inLiftOrder(floors);
  const moving = ordered.find((floor) => floor.id === floorId);
  if (!moving) return Fail(new FloorNotFoundFailure(floorId));
  const rest = ordered.filter((floor) => floor !== moving);
  rest.splice(Math.min(Math.max(to, 0), rest.length), 0, moving);
  return Ok(rest.flatMap((floor, position) => (floor.position === position ? [] : [{ ...floor, position }])));
}

export function findDepartment(floor: Floor, departmentId: string): Department | undefined {
  return floor.departments.find((department) => department.id === departmentId);
}

export function addDepartment(
  floor: Floor,
  input: { id: string; name: string; color?: DepartmentColor; defaultAgentTypeId?: string },
): Result<Floor, InvalidDepartmentNameFailure | DepartmentNameTakenFailure> {
  const [name, nameFailure] = validDepartmentName(floor, input.name, input.id);
  if (nameFailure) {
    return Fail(nameFailure);
  }
  const department: Department = {
    id: input.id,
    name,
    color: input.color ?? nextColor(floor),
    ...(input.defaultAgentTypeId ? { defaultAgentTypeId: input.defaultAgentTypeId } : {}),
  };
  return Ok({ ...floor, departments: [...floor.departments, department] });
}

/** The name the floor director's department gets. */
export const DIRECTOR_DEPARTMENT = "Director's office";

/** The floor's director department: the one it has, or a new one in the first free colour, under a name no other has. */
export function directorDepartment(
  floor: Floor,
  input: { id: string },
): { readonly floor: Floor; readonly department: Department } {
  const existing = floor.departments.find((department) => department.director);
  if (existing) return { floor, department: existing };
  const taken = (name: string) => floor.departments.some((d) => d.name.toLowerCase() === name.toLowerCase());
  let name = DIRECTOR_DEPARTMENT;
  for (let n = 2; taken(name); n += 1) name = `${DIRECTOR_DEPARTMENT} ${n}`;
  const department: Department = { id: input.id, name, color: nextColor(floor), director: true };
  return { floor: { ...floor, departments: [...floor.departments, department] }, department };
}

export function updateDepartment(
  floor: Floor,
  departmentId: string,
  changes: { name?: string; color?: DepartmentColor; defaultAgentTypeId?: string | null },
): Result<Floor, DepartmentNotFoundFailure | InvalidDepartmentNameFailure | DepartmentNameTakenFailure> {
  const current = findDepartment(floor, departmentId);
  if (!current) {
    return Fail(new DepartmentNotFoundFailure(departmentId));
  }
  const [name, nameFailure] =
    changes.name === undefined ? Ok(current.name) : validDepartmentName(floor, changes.name, departmentId);
  if (nameFailure) {
    return Fail(nameFailure);
  }
  const { defaultAgentTypeId: _previous, ...rest } = current;
  const defaultAgentTypeId =
    changes.defaultAgentTypeId === undefined ? current.defaultAgentTypeId : (changes.defaultAgentTypeId ?? undefined);
  const updated: Department = {
    ...rest,
    name,
    color: changes.color ?? current.color,
    ...(defaultAgentTypeId ? { defaultAgentTypeId } : {}),
  };
  return Ok({ ...floor, departments: floor.departments.map((d) => (d.id === departmentId ? updated : d)) });
}

export function removeDepartment(
  floor: Floor,
  departmentId: string,
  staffInDepartment: number,
): Result<Floor, DepartmentNotFoundFailure | DepartmentHasStaffFailure> {
  if (!findDepartment(floor, departmentId)) {
    return Fail(new DepartmentNotFoundFailure(departmentId));
  }
  if (staffInDepartment > 0) {
    return Fail(new DepartmentHasStaffFailure(departmentId));
  }
  return Ok({ ...floor, departments: floor.departments.filter((d) => d.id !== departmentId) });
}

function validDepartmentName(
  floor: Floor,
  rawName: string,
  ownId: string,
): Result<string, InvalidDepartmentNameFailure | DepartmentNameTakenFailure> {
  const name = rawName.trim();
  if (name.length === 0 || name.length > MAX_DEPARTMENT_NAME) {
    return Fail(new InvalidDepartmentNameFailure(name));
  }
  const taken = floor.departments.some((d) => d.id !== ownId && d.name.toLowerCase() === name.toLowerCase());
  if (taken) {
    return Fail(new DepartmentNameTakenFailure(name));
  }
  return Ok(name);
}

function nextColor(floor: Floor): DepartmentColor {
  const used = new Set(floor.departments.map((d) => d.color));
  const free = DEPARTMENT_COLORS.find((color) => !used.has(color));
  return free ?? DEPARTMENT_COLORS[floor.departments.length % DEPARTMENT_COLORS.length]!;
}
