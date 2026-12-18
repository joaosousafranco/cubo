import type {
  AgentTypeView,
  DepartmentView,
  FloorView,
  HarnessView,
  OfficeSnapshot,
  PlaybookView,
  SkillView,
  StaffMemberView,
  TaskStatusView,
  TaskView,
} from '#shared/contract/OfficeSnapshot';

export type PersonStatus = 'waiting' | 'working' | 'failed' | 'queued' | 'idle' | 'free';

export type DepartmentGroup = { readonly department: DepartmentView; readonly staff: readonly StaffMemberView[] };

/** A floor's counts: tasks working, waiting for you and queued, and people without work (the lounge). */
export type FloorActivity = {
  readonly working: number;
  readonly waiting: number;
  readonly queued: number;
  readonly idle: number;
};

const STATUS_PRIORITY: readonly [PersonStatus, readonly TaskStatusView[]][] = [
  ['waiting', ['waiting']],
  ['working', ['starting', 'working']],
  ['failed', ['failed']],
  ['queued', ['queued']],
  ['idle', ['idle', 'stopped']],
];

export function floorById(snapshot: OfficeSnapshot, floorId: string | undefined): FloorView | undefined {
  return snapshot.floors.find((floor) => floor.id === floorId);
}

export function personById(snapshot: OfficeSnapshot, staffId: string | undefined): StaffMemberView | undefined {
  return snapshot.staff.find((person) => person.id === staffId);
}

export function taskById(snapshot: OfficeSnapshot, taskId: string | undefined): TaskView | undefined {
  return snapshot.tasks.find((task) => task.id === taskId);
}

/** Whether a floor's library has the type: its own, a registry's on the floor, or an office-wide one it did not remove. */
export function typeOnFloor(type: AgentTypeView, floor: FloorView | undefined): boolean {
  if (type.floors) return floor !== undefined && type.floors.includes(floor.id);
  if (!floor) return type.floorId === undefined;
  return type.floorId === undefined ? !floor.hiddenTypes?.includes(type.id) : type.floorId === floor.id;
}

/** What a registry is called: its name, else its address's host and path. */
export function registryName(snapshot: OfficeSnapshot, sourceId: string): string {
  const source = snapshot.skillSources.find((one) => one.id === sourceId);
  if (!source) return sourceId;
  return source.name ?? source.url.replace(/^https?:\/\//, '');
}

/** Whether a floor's library has the skill: one given to it, or an office-wide one it did not remove. */
export function skillOnFloor(skill: SkillView, floor: FloorView | undefined): boolean {
  if (!floor) return skill.floors === undefined;
  return skill.floors === undefined ? !floor.hiddenSkills?.includes(skill.id) : skill.floors.includes(floor.id);
}

/**
 * The agent types the user picks from on a floor: its library's. A one-task type (skills only) is for its own task alone.
 * With no floor, the office-wide ones.
 */
export function listedTypes(
  snapshot: Pick<OfficeSnapshot, 'agentTypes' | 'floors'>,
  floorId?: string,
): readonly AgentTypeView[] {
  const floor = snapshot.floors.find((one) => one.id === floorId);
  return snapshot.agentTypes.filter((type) => !type.temporary && typeOnFloor(type, floor));
}

/** The skills of a floor's library; with no floor, the office-wide ones. */
export function skillsOnFloor(
  snapshot: Pick<OfficeSnapshot, 'skills' | 'floors'>,
  floorId?: string,
): readonly SkillView[] {
  const floor = snapshot.floors.find((one) => one.id === floorId);
  return snapshot.skills.filter((skill) => skillOnFloor(skill, floor));
}
/** The office-wide skills a floor removed from its library: its agents do without them until it adds them back. */
export function skillsRemovedFrom(
  snapshot: Pick<OfficeSnapshot, 'skills' | 'floors'>,
  floorId?: string,
): readonly SkillView[] {
  const floor = snapshot.floors.find((one) => one.id === floorId);
  return snapshot.skills.filter((skill) => skill.floors === undefined && floor?.hiddenSkills?.includes(skill.id));
}

/** Whether a person was hired for one task alone (skills only): they leave when it closes. */
export function hereForOneTask(snapshot: OfficeSnapshot, person: Pick<StaffMemberView, 'agentTypeId'>): boolean {
  return agentTypeById(snapshot, person.agentTypeId)?.temporary === true;
}

export function agentTypeById(snapshot: OfficeSnapshot, agentTypeId: string | undefined): AgentTypeView | undefined {
  return snapshot.agentTypes.find((type) => type.id === agentTypeId);
}

export function harnessById(snapshot: OfficeSnapshot, harnessId: string | undefined): HarnessView | undefined {
  return snapshot.harnesses.find((harness) => harness.id === harnessId);
}

export function staffOnFloor(snapshot: OfficeSnapshot, floorId: string): StaffMemberView[] {
  return snapshot.staff.filter((person) => person.floorId === floorId);
}

/** Each department's people; the floor's lead first in theirs, at the head desk. */
export function departmentGroups(snapshot: OfficeSnapshot, floor: FloorView): DepartmentGroup[] {
  const leads = (person: StaffMemberView) => Number(person.id === floor.lead?.staffId);
  return floor.departments.map((department) => ({
    department,
    staff: snapshot.staff
      .filter((person) => person.floorId === floor.id && person.departmentId === department.id)
      .sort((a, b) => leads(b) - leads(a)),
  }));
}

export function openTasks(snapshot: OfficeSnapshot, filter: (task: TaskView) => boolean): TaskView[] {
  return snapshot.tasks
    .filter((task) => task.status !== 'closed' && filter(task))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function openTasksOf(snapshot: OfficeSnapshot, staffId: string): TaskView[] {
  return openTasks(snapshot, (task) => task.staffId === staffId);
}

export function openTasksOnFloor(snapshot: OfficeSnapshot, floorId: string): TaskView[] {
  return openTasks(snapshot, (task) => task.floorId === floorId);
}

/** A floor's queue: the tasks made next first, the latest made next first, then the rest oldest first. */
export function queuedOnFloor(snapshot: OfficeSnapshot, floorId: string): TaskView[] {
  const queued = openTasks(snapshot, (task) => task.floorId === floorId && task.status === 'queued').reverse();
  const next = queued
    .flatMap((task) => (task.prioritisedAt ? [{ task, at: task.prioritisedAt }] : []))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ task }) => task);
  return [...next, ...queued.filter((task) => !task.prioritisedAt)];
}

export function personStatus(snapshot: OfficeSnapshot, staffId: string): PersonStatus {
  const statuses = new Set(openTasksOf(snapshot, staffId).map((task) => task.status));
  const match = STATUS_PRIORITY.find(([, taskStatuses]) => taskStatuses.some((status) => statuses.has(status)));
  return match?.[0] ?? 'free';
}

/** A task's status as its chip says it: a stopped task the person cancelled says so, not that it stopped. */
export function taskChip(task: Pick<TaskView, 'status' | 'cancelledAt'>): TaskStatusView | 'cancelled' {
  return task.status === 'stopped' && task.cancelledAt !== undefined ? 'cancelled' : task.status;
}

/** A person's status as their chip says it: done, unless the task they stand by is one the person cancelled. */
export function personChip(snapshot: OfficeSnapshot, staffId: string): PersonStatus | 'cancelled' {
  const status = personStatus(snapshot, staffId);
  const task = currentTaskOf(snapshot, staffId);
  return task && status === 'idle' && taskChip(task) === 'cancelled' ? 'cancelled' : status;
}

/** The task a person is busy with: the one asking for attention first, then the latest. */
export function currentTaskOf(snapshot: OfficeSnapshot, staffId: string): TaskView | undefined {
  const tasks = openTasksOf(snapshot, staffId);
  const status = personStatus(snapshot, staffId);
  const statuses = STATUS_PRIORITY.find(([name]) => name === status)?.[1] ?? [];
  return tasks.find((task) => statuses.includes(task.status)) ?? tasks[0];
}

/** Whether the turn that ended asks the user something. */
export function needsReply(task: TaskView): boolean {
  return task.status === 'idle' && (task.needsReply?.length ?? 0) > 0;
}

export function floorActivity(snapshot: OfficeSnapshot, floorId: string): FloorActivity {
  const tasks = openTasksOnFloor(snapshot, floorId);
  const count = (statuses: readonly TaskStatusView[]) => tasks.filter((task) => statuses.includes(task.status)).length;
  return {
    working: count(['starting', 'working']),
    waiting: count(['waiting']),
    queued: count(['queued']),
    idle: loungeOf(snapshot, floorId).length,
  };
}

/** The task a task is part of at the top: the main task its lead works on; a main task is its own. */
export function mainTaskOf(snapshot: OfficeSnapshot, task: TaskView): TaskView {
  const seen = new Set([task.id]);
  let main = task;
  for (let parent = taskById(snapshot, main.parentTaskId); parent && !seen.has(parent.id); ) {
    seen.add(parent.id);
    main = parent;
    parent = taskById(snapshot, main.parentTaskId);
  }
  return main;
}

/**
 * The part a helper did on a main task still open, the latest first: they belong to that task and keep their desk, idle,
 * though their part reported and closed, until its lead dismisses them or it closes.
 */
export function helpingOn(snapshot: OfficeSnapshot, staffId: string): TaskView | undefined {
  return snapshot.tasks
    .filter(
      (task) =>
        task.staffId === staffId &&
        task.status === 'closed' &&
        !task.dismissedAt &&
        mainTaskOf(snapshot, task).status !== 'closed',
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/**
 * The lounge: the people of a floor whose main tasks are all finished. Whoever has an open task that is part of a main task
 * still open (theirs, or a lead's they report to) keeps their desk, idle or not; so does a helper the lead did not dismiss,
 * and the floor's lead.
 */
export function loungeOf(snapshot: OfficeSnapshot, floorId: string): StaffMemberView[] {
  const lead = floorById(snapshot, floorId)?.lead?.staffId;
  return staffOnFloor(snapshot, floorId).filter(
    (person) =>
      person.id !== lead &&
      openTasksOf(snapshot, person.id).every((task) => mainTaskOf(snapshot, task).status === 'closed') &&
      !helpingOn(snapshot, person.id),
  );
}

const HOUR_MS = 60 * 60 * 1000;

/** Whole hours until a person leaves, one at the least: they go at the next hourly check. */
export function hoursUntil(releaseAt: string, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(releaseAt) - now) / HOUR_MS));
}

const ACTIVE_STATUSES = new Set(['starting', 'working', 'waiting']);

/** How many people hold a running session now: each counts once, however many of their tasks run. */
export function peopleWorking(snapshot: OfficeSnapshot): number {
  return new Set(
    snapshot.tasks.flatMap((task) => (task.staffId && ACTIVE_STATUSES.has(task.status) ? [task.staffId] : [])),
  ).size;
}

/** The library's playbooks a floor's tasks may follow: those for any floor, and those for its kind (git or a folder). */
export function playbooksFor(snapshot: OfficeSnapshot, floorId: string): readonly PlaybookView[] {
  const git = floorById(snapshot, floorId)?.git !== undefined;
  return snapshot.playbooks.filter((playbook) => playbook.floors === 'any' || (playbook.floors === 'git') === git);
}
