import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { PlanItem } from '@cubo/contract/kernel/AgentActivity';
import type { TaskState } from '@cubo/contract/kernel/TaskStates';

import type { OfficeSelectors } from './OfficeSelectors';

/**
 * The groups of the Tasks page, in the order it shows them: the six states open work can be in, then closed work. Open
 * work is never delivered: Delivered shows as an ending under Closed.
 */
export const TASK_GROUPS = [
  'needsYou',
  'failed',
  'readyForReview',
  'working',
  'queued',
  'stopped',
  'closed',
] as const satisfies readonly (TaskState | 'closed')[];

export type TaskGroup = (typeof TASK_GROUPS)[number];

export type TaskFilter = 'all' | 'open' | 'closed';

/** How many closed tasks the Tasks page lists, newest first: every open task shows. */
export const RECENT_CLOSED = 50;

export type TaskGroupList = { readonly group: TaskGroup; readonly tasks: readonly TaskView[] };

/** Who worked on a task: its lead, whoever is still on a sub-task and whoever is done with theirs. */
export type TaskTeam = {
  readonly lead: TaskView;
  readonly working: readonly TaskView[];
  readonly done: readonly TaskView[];
};

/**
 * Where a task came from: the task it is part of, or the task that started it, and that task's person; or the floor
 * director, named in `by`, who started it for the user.
 */
export type TaskOrigin = {
  readonly kind: 'subTask' | 'startedFrom' | 'givenByDirector';
  readonly task?: TaskView;
  readonly by?: string;
};

/** One step of the Flow tab: done, under way, waiting for the user, stopped or still to come. */
export type StationState = 'done' | 'current' | 'yours' | 'stopped' | 'todo';

export type Station = {
  readonly kind: 'given' | 'plan' | 'colleagues' | 'review' | 'report';
  readonly label: string;
  readonly state: StationState;
  readonly count?: number;
};

export type FlowLine = {
  readonly task: TaskView;
  readonly worker: string;
  readonly stations: readonly Station[];
  /** What the line is doing now: the plan step under way, else its last step done. */
  readonly now?: string;
  /** The lines of the sub-tasks this line handed out, which branch from it. */
  readonly children: readonly FlowLine[];
};

export type TaskFlow = {
  /** The task's own line, the root of the tree. */
  readonly root: FlowLine;
  /** Every line, the root first, then each branch in depth order. */
  readonly lines: readonly FlowLine[];
  readonly done: number;
  readonly total: number;
};

/**
 * The few words after a task's state that every view says alike: whom a working task is with (the first colleague and how
 * many more, or the lead its part reports to), that a queued one is starting, or that a working one is finishing or waits
 * for its pull request to merge.
 */
export type StateDetail =
  | { readonly kind: 'with'; readonly name: string; readonly more: number }
  | { readonly kind: 'starting' | 'finishing' | 'merging' | 'monitoring' };

const STOPPED = new Set(['stopped', 'failed']);

/** A task and the sub-tasks given out from it: the Tasks page's list, its team, its lineage and its flow. */
export class TaskTree {
  constructor(private readonly selectors: OfficeSelectors) {}

  /** Every sub-task given out from a task, oldest first. */
  subTasksOf(snapshot: OfficeSnapshot, taskId: string): TaskView[] {
    return snapshot.tasks
      .filter((task) => task.parentTaskId === taskId)
      .sort((a, b) => this.byCreation(a, b));
  }

  /**
   * A task's sub-tasks as the Tasks page lists them: the open ones first, the closed ones last, each oldest first so an
   * open sub-task keeps its place while its status changes.
   */
  subTasksListed(snapshot: OfficeSnapshot, taskId: string): TaskView[] {
    const subs = this.subTasksOf(snapshot, taskId);
    return [
      ...subs.filter((sub) => sub.status !== 'closed'),
      ...subs.filter((sub) => sub.status === 'closed'),
    ];
  }

  /** Who a person or a task is called: the person's name, or their agent type's title while nobody has it. */
  workerName(snapshot: OfficeSnapshot, task: TaskView): string {
    return (
      this.selectors.personById(snapshot, task.staffId)?.name ??
      this.selectors.agentTypeById(snapshot, task.agentTypeId)?.title ??
      task.agentTypeId
    );
  }

  /** The colleagues a task waits for: whoever has one of its sub-tasks open. Nobody while the task itself works. */
  colleaguesAwaited(snapshot: OfficeSnapshot, task: TaskView): string[] {
    if (task.status !== 'idle') return [];
    const names = this.subTasksOf(snapshot, task.id)
      .filter((sub) => sub.status !== 'closed')
      .map((sub) => this.workerName(snapshot, sub));
    return [...new Set(names)];
  }

  /** The words every view says after a task's state, from its display state; none when it has nothing more to say. */
  stateDetailOf(snapshot: OfficeSnapshot, task: TaskView): StateDetail | undefined {
    const display = this.selectors.displayStateOf(snapshot, task);
    if (display.state === 'queued') return display.starting ? { kind: 'starting' } : undefined;
    if (display.state !== 'working') return undefined;
    const parent = this.selectors.taskById(snapshot, task.parentTaskId);
    const names =
      display.on === 'colleagues'
        ? this.colleaguesAwaited(snapshot, task)
        : display.on === 'lead' && parent
          ? [this.workerName(snapshot, parent)]
          : [];
    const [first, ...rest] = names;
    if (first !== undefined) return { kind: 'with', name: first, more: rest.length };
    if (display.on === 'finishing') return { kind: 'finishing' };
    if (display.on === 'watching') return { kind: 'monitoring' };
    return display.on === 'merge' ? { kind: 'merging' } : undefined;
  }

  /** Where the Tasks page lists a task: under its state, or under Closed. */
  taskGroup(snapshot: OfficeSnapshot, task: TaskView): TaskGroup {
    return this.selectors.displayStateOf(snapshot, task).state;
  }

  /**
   * The Tasks page's list for a floor: the tasks the user gave (sub-tasks show inside them), filtered and searched by task,
   * person or type, in groups. Every open task shows; of the closed ones, the most recent.
   */
  tasksPageList(
    snapshot: OfficeSnapshot,
    floorId: string,
    filter: TaskFilter,
    query: string,
  ): TaskGroupList[] {
    const wanted = query.trim().toLowerCase();
    const matches = (task: TaskView) =>
      [
        task.title,
        this.selectors.personById(snapshot, task.staffId)?.name ?? '',
        this.selectors.agentTypeById(snapshot, task.agentTypeId)?.title ?? '',
      ]
        .join('\n')
        .toLowerCase()
        .includes(wanted);
    const tops = snapshot.tasks
      .filter((task) => task.floorId === floorId && !task.parentTaskId)
      .sort((a, b) => this.byUpdate(a, b));
    const open = tops.filter((task) => task.status !== 'closed');
    const closed = tops.filter((task) => task.status === 'closed').slice(0, RECENT_CLOSED);
    const listed = filter === 'open' ? open : filter === 'closed' ? closed : [...open, ...closed];
    const found = listed.filter(
      (task) =>
        !wanted || matches(task) || this.subTasksOf(snapshot, task.id).some((sub) => matches(sub)),
    );
    return TASK_GROUPS.map((group) => ({
      group,
      tasks: found.filter((task) => this.taskGroup(snapshot, task) === group),
    })).filter((list) => list.tasks.length > 0);
  }

  /** How many rows the Tasks page shows for these tasks: each task, and the sub-tasks it lists inside it. */
  rowsListed(snapshot: OfficeSnapshot, tasks: readonly TaskView[]): number {
    return this.rowsIn(tasks, this.subTaskCounts(snapshot));
  }

  /** How many rows each filter of the Tasks page lists for a floor, sub-tasks included, with the same search. */
  taskFilterCounts(
    snapshot: OfficeSnapshot,
    floorId: string,
    query: string,
  ): Record<TaskFilter, number> {
    const subTasks = this.subTaskCounts(snapshot);
    const count = (filter: TaskFilter) =>
      this.tasksPageList(snapshot, floorId, filter, query).reduce(
        (total, list) => total + this.rowsIn(list.tasks, subTasks),
        0,
      );
    return { all: count('all'), open: count('open'), closed: count('closed') };
  }

  /** Each task's row and the rows of its sub-tasks, from the sub-tasks counted per parent. */
  private rowsIn(tasks: readonly TaskView[], subTasks: ReadonlyMap<string, number>): number {
    return tasks.reduce((total, task) => total + 1 + (subTasks.get(task.id) ?? 0), 0);
  }

  /** How many sub-tasks each task has, every one listed inside it, counted in one pass over the tasks. */
  private subTaskCounts(snapshot: OfficeSnapshot): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const task of snapshot.tasks) {
      if (task.parentTaskId !== undefined)
        counts.set(task.parentTaskId, (counts.get(task.parentTaskId) ?? 0) + 1);
    }
    return counts;
  }

  /** The team of a task: the task itself leads, even closed; its sub-tasks are working until they close, oldest first. */
  taskTeam(snapshot: OfficeSnapshot, task: TaskView): TaskTeam {
    const subs = this.subTasksOf(snapshot, task.id);
    return {
      lead: task,
      working: subs.filter((sub) => sub.status !== 'closed'),
      done: subs.filter((sub) => sub.status === 'closed'),
    };
  }

  /**
   * The tasks a task is part of, from the one the user gave down to the task itself: one task alone when it is the user's
   * own.
   */
  lineageOf(snapshot: OfficeSnapshot, task: TaskView): TaskView[] {
    const chain = [task];
    let parent = this.selectors.taskById(snapshot, task.parentTaskId);
    while (parent && !chain.includes(parent)) {
      chain.unshift(parent);
      parent = this.selectors.taskById(snapshot, parent.parentTaskId);
    }
    return chain;
  }

  originOf(snapshot: OfficeSnapshot, task: TaskView): TaskOrigin | undefined {
    const from = task.parentTaskId ?? task.startedFrom;
    if (!from)
      return task.givenByDirector
        ? { kind: 'givenByDirector', by: task.givenByDirector.name }
        : undefined;
    const source = this.selectors.taskById(snapshot, from);
    const by = source ? this.selectors.personById(snapshot, source.staffId)?.name : undefined;
    return {
      kind: task.parentTaskId ? 'subTask' : 'startedFrom',
      ...(source ? { task: source } : {}),
      ...(by ? { by } : {}),
    };
  }

  private planStations(plan: readonly PlanItem[], task: TaskView): Station[] {
    return plan.map((item) => ({
      kind: 'plan',
      label: item.content,
      state:
        item.status === 'completed' || task.status === 'closed'
          ? 'done'
          : item.status === 'in_progress'
            ? STOPPED.has(task.status)
              ? 'stopped'
              : 'current'
            : 'todo',
    }));
  }

  private nowOf(stations: readonly Station[]): string | undefined {
    const plan = stations.filter((station) => station.kind === 'plan');
    return (
      plan.find((station) => station.state === 'current') ??
      plan.findLast((station) => station.state === 'done')
    )?.label;
  }

  /**
   * The task as a tree of assembly lines, from the snapshot alone. The root is the lead's line: given by the user, its plan,
   * its colleagues' sub-tasks and the user's review. Each sub-task branches from the line that handed it out: given by that
   * line's person, its plan, its own colleagues' sub-tasks when it handed any out, and its report back.
   */
  taskFlow(snapshot: OfficeSnapshot, task: TaskView, you: string): TaskFlow {
    const seen = new Set<string>();
    const lineOf = (line: TaskView, giver: string, closing: Station): FlowLine => {
      seen.add(line.id);
      const worker = this.workerName(snapshot, line);
      const subs = this.subTasksOf(snapshot, line.id).filter((sub) => !seen.has(sub.id));
      const openSubs = subs.filter((sub) => sub.status !== 'closed').length;
      const stations: Station[] = [
        { kind: 'given', label: giver, state: 'done' },
        ...this.planStations(line.plan, line),
        ...(subs.length > 0
          ? [
              {
                kind: 'colleagues' as const,
                label: subs.map((sub) => this.workerName(snapshot, sub)).join(', '),
                state: openSubs === 0 ? ('done' as const) : ('current' as const),
                count: subs.length,
              },
            ]
          : []),
        closing,
      ];
      const children = subs.map((sub) => lineOf(sub, worker, this.reportOf(sub, worker)));
      return { task: line, worker, stations, children, ...this.withNow(stations) };
    };
    const openSubs = this.subTasksOf(snapshot, task.id).filter(
      (sub) => sub.status !== 'closed',
    ).length;
    const review: StationState =
      task.status === 'closed'
        ? 'done'
        : STOPPED.has(task.status)
          ? 'stopped'
          : task.status === 'waiting' || (task.status === 'idle' && openSubs === 0)
            ? 'yours'
            : 'todo';
    const root = lineOf(task, you, { kind: 'review', label: you, state: review });
    const flatten = (line: FlowLine): FlowLine[] => [line, ...line.children.flatMap(flatten)];
    const lines = flatten(root);
    const all = lines.flatMap((line) => line.stations);
    return {
      root,
      lines,
      done: all.filter((station) => station.state === 'done').length,
      total: all.length,
    };
  }

  private reportOf(sub: TaskView, to: string): Station {
    return {
      kind: 'report',
      label: to,
      state: sub.status === 'closed' ? 'done' : STOPPED.has(sub.status) ? 'stopped' : 'todo',
    };
  }

  private withNow(stations: readonly Station[]): Pick<FlowLine, 'now'> {
    const now = this.nowOf(stations);
    return now ? { now } : {};
  }

  private byCreation(a: TaskView, b: TaskView): number {
    return a.createdAt.localeCompare(b.createdAt);
  }

  private byUpdate(a: TaskView, b: TaskView): number {
    return b.updatedAt.localeCompare(a.updatedAt);
  }
}
