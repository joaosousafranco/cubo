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
} from '@cubo/contract/contract/OfficeSnapshot';

import { PERSON_STATE, type PersonState, STATE_RANK, type TaskState } from './WorkState';

export type PersonStatus = 'waiting' | 'working' | 'failed' | 'queued' | 'idle' | 'free';

export type DepartmentGroup = {
  readonly department: DepartmentView;
  readonly staff: readonly StaffMemberView[];
};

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

const HOUR_MS = 60 * 60 * 1000;

const ACTIVE_STATUSES = new Set(['starting', 'working', 'waiting']);

/** What the office snapshot says about its floors, people and tasks, read the same way everywhere. */
export class OfficeSelectors {
  floorById(snapshot: OfficeSnapshot, floorId: string | undefined): FloorView | undefined {
    return snapshot.floors.find((floor) => floor.id === floorId);
  }

  personById(snapshot: OfficeSnapshot, staffId: string | undefined): StaffMemberView | undefined {
    return snapshot.staff.find((person) => person.id === staffId);
  }

  taskById(snapshot: OfficeSnapshot, taskId: string | undefined): TaskView | undefined {
    return snapshot.tasks.find((task) => task.id === taskId);
  }

  /** Whether a floor's library has the type: its own, a registry's on the floor, or an office-wide one it did not remove. */
  typeOnFloor(type: AgentTypeView, floor: FloorView | undefined): boolean {
    if (type.floors) return floor !== undefined && type.floors.includes(floor.id);
    if (!floor) return type.floorId === undefined;
    return type.floorId === undefined
      ? !floor.hiddenTypes?.includes(type.id)
      : type.floorId === floor.id;
  }

  /** What a registry is called: its name, else its address's host and path. */
  registryName(snapshot: OfficeSnapshot, sourceId: string): string {
    const source = snapshot.skillSources.find((one) => one.id === sourceId);
    if (!source) return sourceId;
    return source.name ?? source.url.replace(/^https?:\/\//, '');
  }

  /** Whether a floor's library has the skill: one given to it, or an office-wide one it did not remove. */
  skillOnFloor(skill: SkillView, floor: FloorView | undefined): boolean {
    if (!floor) return skill.floors === undefined;
    return skill.floors === undefined
      ? !floor.hiddenSkills?.includes(skill.id)
      : skill.floors.includes(floor.id);
  }

  /**
   * The agent types the user picks from on a floor: its library's. A one-task type (skills only) is for its own task alone.
   * With no floor, the office-wide ones.
   */
  listedTypes(
    snapshot: Pick<OfficeSnapshot, 'agentTypes' | 'floors'>,
    floorId?: string,
  ): readonly AgentTypeView[] {
    const floor = snapshot.floors.find((one) => one.id === floorId);
    return snapshot.agentTypes.filter((type) => !type.temporary && this.typeOnFloor(type, floor));
  }

  /** The skills of a floor's library; with no floor, the office-wide ones. */
  skillsOnFloor(
    snapshot: Pick<OfficeSnapshot, 'skills' | 'floors'>,
    floorId?: string,
  ): readonly SkillView[] {
    const floor = snapshot.floors.find((one) => one.id === floorId);
    return snapshot.skills.filter((skill) => this.skillOnFloor(skill, floor));
  }

  /** The office-wide skills a floor removed from its library: its agents do without them until it adds them back. */
  skillsRemovedFrom(
    snapshot: Pick<OfficeSnapshot, 'skills' | 'floors'>,
    floorId?: string,
  ): readonly SkillView[] {
    const floor = snapshot.floors.find((one) => one.id === floorId);
    return snapshot.skills.filter(
      (skill) => skill.floors === undefined && floor?.hiddenSkills?.includes(skill.id),
    );
  }

  /** Whether a person was hired for one task alone (skills only): they leave when it closes. */
  hereForOneTask(snapshot: OfficeSnapshot, person: Pick<StaffMemberView, 'agentTypeId'>): boolean {
    return this.agentTypeById(snapshot, person.agentTypeId)?.temporary === true;
  }

  agentTypeById(
    snapshot: OfficeSnapshot,
    agentTypeId: string | undefined,
  ): AgentTypeView | undefined {
    return snapshot.agentTypes.find((type) => type.id === agentTypeId);
  }

  harnessById(snapshot: OfficeSnapshot, harnessId: string | undefined): HarnessView | undefined {
    return snapshot.harnesses.find((harness) => harness.id === harnessId);
  }

  staffOnFloor(snapshot: OfficeSnapshot, floorId: string): StaffMemberView[] {
    return snapshot.staff.filter((person) => person.floorId === floorId);
  }

  /** Each department's people; the floor's lead first in theirs, at the head desk. */
  departmentGroups(snapshot: OfficeSnapshot, floor: FloorView): DepartmentGroup[] {
    const leads = (person: StaffMemberView) => Number(person.id === floor.lead?.staffId);
    return floor.departments.map((department) => ({
      department,
      staff: snapshot.staff
        .filter((person) => person.floorId === floor.id && person.departmentId === department.id)
        .sort((a, b) => leads(b) - leads(a)),
    }));
  }

  openTasks(snapshot: OfficeSnapshot, filter: (task: TaskView) => boolean): TaskView[] {
    return snapshot.tasks
      .filter((task) => task.status !== 'closed' && filter(task))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  openTasksOf(snapshot: OfficeSnapshot, staffId: string): TaskView[] {
    return this.openTasks(snapshot, (task) => task.staffId === staffId);
  }

  openTasksOnFloor(snapshot: OfficeSnapshot, floorId: string): TaskView[] {
    return this.openTasks(snapshot, (task) => task.floorId === floorId);
  }

  /** A floor's queue: the tasks made next first, the latest made next first, then the rest oldest first. */
  queuedOnFloor(snapshot: OfficeSnapshot, floorId: string): TaskView[] {
    const queued = this.openTasks(
      snapshot,
      (task) => task.floorId === floorId && task.status === 'queued',
    ).reverse();
    const next = queued
      .flatMap((task) => (task.prioritisedAt ? [{ task, at: task.prioritisedAt }] : []))
      .sort((a, b) => b.at.localeCompare(a.at))
      .map(({ task }) => task);
    return [...next, ...queued.filter((task) => !task.prioritisedAt)];
  }

  personStatus(snapshot: OfficeSnapshot, staffId: string): PersonStatus {
    const statuses = new Set(this.openTasksOf(snapshot, staffId).map((task) => task.status));
    const match = STATUS_PRIORITY.find(([, taskStatuses]) =>
      taskStatuses.some((status) => statuses.has(status)),
    );
    return match?.[0] ?? 'free';
  }

  /** A task's status as its chip says it: a stopped task the person cancelled says so, not that it stopped. */
  taskChip(task: Pick<TaskView, 'status' | 'cancelledAt'>): TaskStatusView | 'cancelled' {
    return task.status === 'stopped' && task.cancelledAt !== undefined ? 'cancelled' : task.status;
  }

  /** A person's status as their chip says it: done, unless the task they stand by is one the person cancelled. */
  personChip(snapshot: OfficeSnapshot, staffId: string): PersonStatus | 'cancelled' {
    const status = this.personStatus(snapshot, staffId);
    const task = this.currentTaskOf(snapshot, staffId);
    return task && status === 'idle' && this.taskChip(task) === 'cancelled' ? 'cancelled' : status;
  }

  /** Where a task stands, the one way every row, badge, dot, group and flow station reads it. */
  taskState(snapshot: Pick<OfficeSnapshot, 'tasks'>, task: TaskView): TaskState {
    switch (task.status) {
      case 'waiting':
        return 'needsYou';
      case 'idle':
        if (this.needsReply(task)) return 'needsYou';
        return this.hasOpenSubTasks(snapshot, task) ? 'withColleagues' : 'toReview';
      case 'stopped':
        return task.cancelledAt === undefined ? 'stopped' : 'cancelled';
      default:
        return task.status;
    }
  }

  /** Where a person stands: their current task's state, where starting reads as working; free with no open task. */
  personState(snapshot: OfficeSnapshot, staffId: string): PersonState {
    const task = this.currentTaskOf(snapshot, staffId);
    return task ? PERSON_STATE[this.taskState(snapshot, task)] : 'free';
  }

  /** The task behind a person's state: their most pressing open task, the latest of those equally pressing. */
  currentTaskOf(snapshot: OfficeSnapshot, staffId: string): TaskView | undefined {
    const rank = (task: TaskView) => STATE_RANK[this.taskState(snapshot, task)];
    return this.openTasksOf(snapshot, staffId).reduce<TaskView | undefined>(
      (best, task) => (best && rank(best) <= rank(task) ? best : task),
      undefined,
    );
  }

  private hasOpenSubTasks(snapshot: Pick<OfficeSnapshot, 'tasks'>, task: TaskView): boolean {
    return snapshot.tasks.some((sub) => sub.parentTaskId === task.id && sub.status !== 'closed');
  }

  /** Whether the turn that ended asks the user something. */
  needsReply(task: TaskView): boolean {
    return task.status === 'idle' && (task.needsReply?.length ?? 0) > 0;
  }

  floorActivity(snapshot: OfficeSnapshot, floorId: string): FloorActivity {
    const tasks = this.openTasksOnFloor(snapshot, floorId);
    const count = (statuses: readonly TaskStatusView[]) =>
      tasks.filter((task) => statuses.includes(task.status)).length;
    return {
      working: count(['starting', 'working']),
      waiting: count(['waiting']),
      queued: count(['queued']),
      idle: this.loungeOf(snapshot, floorId).length,
    };
  }

  /** The task a task is part of at the top: the main task its lead works on; a main task is its own. */
  mainTaskOf(snapshot: OfficeSnapshot, task: TaskView): TaskView {
    const seen = new Set([task.id]);
    let main = task;
    for (
      let parent = this.taskById(snapshot, main.parentTaskId);
      parent && !seen.has(parent.id);
    ) {
      seen.add(parent.id);
      main = parent;
      parent = this.taskById(snapshot, main.parentTaskId);
    }
    return main;
  }

  /**
   * The part a helper did on a main task still open, the latest first: they belong to that task and keep their desk, idle,
   * though their part reported and closed, until its lead dismisses them or it closes.
   */
  helpingOn(snapshot: OfficeSnapshot, staffId: string): TaskView | undefined {
    return snapshot.tasks
      .filter(
        (task) =>
          task.staffId === staffId &&
          task.status === 'closed' &&
          !task.dismissedAt &&
          this.mainTaskOf(snapshot, task).status !== 'closed',
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  }

  /**
   * The lounge: the people of a floor whose main tasks are all finished. Whoever has an open task that is part of a main task
   * still open (theirs, or a lead's they report to) keeps their desk, idle or not; so does a helper the lead did not dismiss,
   * and the floor's lead.
   */
  loungeOf(snapshot: OfficeSnapshot, floorId: string): StaffMemberView[] {
    const lead = this.floorById(snapshot, floorId)?.lead?.staffId;
    return this.staffOnFloor(snapshot, floorId).filter(
      (person) =>
        person.id !== lead &&
        this.openTasksOf(snapshot, person.id).every(
          (task) => this.mainTaskOf(snapshot, task).status === 'closed',
        ) &&
        !this.helpingOn(snapshot, person.id),
    );
  }

  /** Whole hours until a person leaves, one at the least: they go at the next hourly check. */
  hoursUntil(releaseAt: string, now: number): number {
    return Math.max(1, Math.ceil((Date.parse(releaseAt) - now) / HOUR_MS));
  }

  /** How many people hold a running session now: each counts once, however many of their tasks run. */
  peopleWorking(snapshot: OfficeSnapshot): number {
    return new Set(
      snapshot.tasks.flatMap((task) =>
        task.staffId && ACTIVE_STATUSES.has(task.status) ? [task.staffId] : [],
      ),
    ).size;
  }

  /** The library's playbooks a floor's tasks may follow: those for any floor, and those for its kind (git or a folder). */
  playbooksFor(snapshot: OfficeSnapshot, floorId: string): readonly PlaybookView[] {
    const git = this.floorById(snapshot, floorId)?.git !== undefined;
    return snapshot.playbooks.filter(
      (playbook) => playbook.floors === 'any' || (playbook.floors === 'git') === git,
    );
  }
}
