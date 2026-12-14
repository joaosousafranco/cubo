import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../agent-type/AgentType';
import { BUILT_IN_DEPARTMENTS } from '../agent-type/BuiltInAgentTypes';
import type { Department, Floor } from '../floor/Floor';
import { NoAssigneeFailure } from '../task/failures/NoAssigneeFailure';
import { isActive, isOpen, type Task } from '../task/Task';
import type { StaffMember } from './StaffMember';

/** Busy: a turn of theirs runs now (starting, working, or waiting for the user's answer). */
export function isBusy(staffId: string, tasks: readonly Task[]): boolean {
  return tasks.some((task) => task.staffId === staffId && isActive(task));
}

/** Has work: an open task of theirs that is not stopped. A stopped task is not work until it restarts. */
export function hasWork(staffId: string, tasks: readonly Task[]): boolean {
  return tasks.some((task) => task.staffId === staffId && isOpen(task) && task.status !== 'stopped');
}

/** The task a sub-task is part of, unless the lead dismissed its person from it: they still belong to that task. */
function heldBy(task: Task, tasks: readonly Task[]): Task | undefined {
  return task.dismissedAt ? undefined : tasks.find((other) => other.id === task.parentTaskId);
}

/** On a task: a helper who was not dismissed, whose lead's task is still open, keeps their desk though their part is done. */
export function helpsOnOpenTask(staffId: string, tasks: readonly Task[]): boolean {
  return tasks.some((task) => {
    const parent = task.staffId === staffId ? heldBy(task, tasks) : undefined;
    return parent !== undefined && isOpen(parent);
  });
}

/** When a task let its person go: its close, or for a helper not dismissed, the close of the task they helped on. */
function freedAt(task: Task, tasks: readonly Task[]): string {
  const closes = [task, heldBy(task, tasks)].flatMap((t) => (t ? [t.closedAt ?? t.updatedAt] : []));
  return closes.sort(compare).at(-1)!;
}

/**
 * Since when a person has had no open task: the later of their hire and their last task's close. Nothing while a task of
 * theirs is open, stopped ones included, since a stopped task can restart, nor while they help on a task still open.
 */
export function withoutWorkSince(
  member: Pick<StaffMember, 'id' | 'hiredAt'>,
  tasks: readonly Task[],
): string | undefined {
  const theirs = tasks.filter((task) => task.staffId === member.id);
  if (theirs.some(isOpen) || helpsOnOpenTask(member.id, tasks)) return undefined;
  const closes = theirs.map((task) => freedAt(task, tasks)).filter((closed) => closed > member.hiredAt);
  return closes.sort(compare).at(-1) ?? member.hiredAt;
}

/** How many people hold a running session now: each counts once, however many of their tasks run. */
export function peopleWorking(tasks: readonly Task[]): number {
  return new Set(tasks.filter(isActive).flatMap((task) => (task.staffId ? [task.staffId] : []))).size;
}

/** Where a hire sits: a department of the floor, or a new one named for the agent type. */
export type DepartmentChoice =
  | { readonly kind: 'existing'; readonly department: Department }
  | { readonly kind: 'new'; readonly name: string };

/** The person takes the task now, in a session of its own. */
export type AssignDecision = { readonly kind: 'assign'; readonly staff: StaffMember };

/** Everyone of the type works (or there is nobody of it yet): someone new is hired for it. */
export type HireDecision = { readonly kind: 'hire'; readonly name: string; readonly department: DepartmentChoice };

/** The office is at its limit of people working at once: the task waits, for the person or the first free one. */
export type QueueDecision = { readonly kind: 'queue'; readonly staff?: StaffMember };

export type StaffingDecision = AssignDecision | HireDecision | QueueDecision;

/** The decision with the numbers behind it, for the New task dialog. */
export type StaffingCheck<D extends StaffingDecision = StaffingDecision> = {
  readonly decision: D;
  readonly ofType: number;
  readonly ofTypeWorking: number;
  readonly peopleWorking: number;
  readonly limit: number;
};

export type StaffingRequest = {
  readonly floor: Floor;
  readonly agentType: AgentType;
  /** Everyone on the floor. */
  readonly staff: readonly StaffMember[];
  readonly tasks: readonly Task[];
  readonly limit: number;
  readonly autoHire: boolean;
  /** The name a hire would get. */
  readonly hireName: string;
  /** An existing department the office judged fits a type that has none of its own. */
  readonly joinDepartmentId?: string;
};

/**
 * Who takes a new task of a type, without changing anything: a person of the type without work (the one without work the
 * longest); else, when hiring is on, a new hire seated in the type's department; else the least busy person of the type,
 * alongside their other work. At the limit of people working at once the task waits in the queue.
 */
export function checkStaffing(request: StaffingRequest): Result<StaffingCheck, NoAssigneeFailure> {
  const { floor, agentType, tasks, limit } = request;
  const ofType = request.staff.filter((s) => s.floorId === floor.id && s.agentTypeId === agentType.id);
  const working = peopleWorking(tasks);
  const atLimit = working >= limit;
  const check = (decision: StaffingDecision): StaffingCheck => ({
    decision,
    ofType: ofType.length,
    ofTypeWorking: ofType.filter((s) => hasWork(s.id, tasks)).length,
    peopleWorking: working,
    limit,
  });
  const free = ofType
    .filter((s) => !hasWork(s.id, tasks))
    .sort((a, b) => compare(idleSince(a, tasks), idleSince(b, tasks)) || compare(a.hiredAt, b.hiredAt))[0];
  if (free) return Ok(check(atLimit ? { kind: 'queue', staff: free } : { kind: 'assign', staff: free }));
  if (!request.autoHire) {
    const openTasks = (s: StaffMember) => tasks.filter((t) => t.staffId === s.id && isOpen(t)).length;
    const leastBusy = [...ofType].sort((a, b) => openTasks(a) - openTasks(b) || compare(a.hiredAt, b.hiredAt))[0];
    if (!leastBusy) return Fail(new NoAssigneeFailure(agentType.id, agentType.title));
    return Ok(check(atLimit ? { kind: 'queue', staff: leastBusy } : { kind: 'assign', staff: leastBusy }));
  }
  if (atLimit) return Ok(check({ kind: 'queue' }));
  return Ok(
    check({
      kind: 'hire',
      name: request.hireName,
      department: departmentFor(floor, agentType, request.staff, request.joinDepartmentId),
    }),
  );
}

/**
 * A task given to a chosen person starts at once in a session of its own, also while they work on other tasks, unless the
 * office is at its limit of people working at once and they are not one of them: then it waits for room.
 */
export function checkForPerson(
  person: StaffMember,
  tasks: readonly Task[],
  limit: number,
): StaffingCheck<AssignDecision | QueueDecision> {
  const working = peopleWorking(tasks);
  const queue = working >= limit && !isBusy(person.id, tasks);
  return {
    decision: queue ? { kind: 'queue', staff: person } : { kind: 'assign', staff: person },
    ofType: 1,
    ofTypeWorking: hasWork(person.id, tasks) ? 1 : 0,
    peopleWorking: working,
    limit,
  };
}

/**
 * Where a hire of the type sits, never in the director's office: the department that suggests the type; else the one where people of the type sit; else one
 * named for it; else the existing department the office judged fits it; else a new one named for the type.
 */
export function departmentFor(
  floor: Floor,
  agentType: AgentType,
  staff: readonly StaffMember[],
  joinDepartmentId?: string,
): DepartmentChoice {
  const existing = (department: Department | undefined): DepartmentChoice | undefined =>
    department ? { kind: 'existing', department } : undefined;
  const seatsType = (d: Department) =>
    staff.some((s) => s.floorId === floor.id && s.departmentId === d.id && s.agentTypeId === agentType.id);
  const name = departmentNameFor(agentType);
  // The director's office is the head desk's alone: nobody is ever staffed into it.
  const departments = floor.departments.filter((d) => !d.director);
  return (
    existing(departments.find((d) => d.defaultAgentTypeId === agentType.id)) ??
    existing(departments.find(seatsType)) ??
    existing(departments.find((d) => d.name.toLowerCase() === name.toLowerCase())) ??
    existing(departments.find((d) => d.id === joinDepartmentId)) ?? { kind: 'new', name }
  );
}

/** Whether a hire of the type would make a department of its own: only then is it worth asking which one fits. */
export function needsDepartment(floor: Floor, agentType: AgentType, staff: readonly StaffMember[]): boolean {
  return departmentFor(floor, agentType, staff).kind === 'new';
}

const MAX_DEPARTMENT_NAME = 40;

/** Where the people of one-task types sit. */
export const TEMPORARY_DEPARTMENT = 'Temporary';

/** A built-in's usual department; any other type's department is named for its title. */
export function departmentNameFor(agentType: Pick<AgentType, 'id' | 'title' | 'temporary'>): string {
  if (agentType.temporary) return TEMPORARY_DEPARTMENT;
  const name = BUILT_IN_DEPARTMENTS[agentType.id] ?? agentType.title.trim();
  return name.length > MAX_DEPARTMENT_NAME ? name.slice(0, MAX_DEPARTMENT_NAME).trimEnd() : name;
}

/** When the person last ran out of work: their latest task change, or their hire when they never had a task. */
function idleSince(member: StaffMember, tasks: readonly Task[]): string {
  const changes = tasks.filter((t) => t.staffId === member.id).map((t) => t.updatedAt);
  return changes.sort(compare).at(-1) ?? member.hiredAt;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
