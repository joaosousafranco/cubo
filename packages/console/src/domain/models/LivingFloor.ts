import type {
  OfficeSnapshot,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';

import type { OfficeSelectors } from './OfficeSelectors';
import type { TaskTree } from './TaskTree';

/** How a person at their desk is drawn: what they are doing now, or waiting. */
export type Pose = 'typing' | 'reading' | 'running' | 'browsing' | 'thinking' | 'waiting';

/** Every cue the floor draws, in the order its legend explains them. */
export const FLOOR_CUES = [
  'pose',
  'light',
  'handoff',
  'clock',
  'whiteboard',
  'screen',
  'huddle',
] as const;

export type FloorCue = (typeof FLOOR_CUES)[number];

/** The most pieces of work the whiteboard lists. */
export const WHITEBOARD_ROWS = 4;

/** A hand-over in progress: work given from one person to another, drawn as a line between their desks. */
export type Handoff = {
  readonly from: StaffMemberView;
  readonly to: StaffMemberView;
  readonly title: string;
};

/** The next round the floor's clock counts down to: a repeating task's next run. */
export type NextRound = { readonly task: TaskView; readonly at: string };

/** A row of the whiteboard: a piece of work going on and its step, if its plan names one. */
export type WhiteboardRow = {
  readonly task: TaskView;
  readonly step?: string;
  readonly done: number;
  readonly total: number;
};

/** People working on one piece of work at once, gathered at the table. */
export type Huddle = { readonly task: TaskView; readonly people: readonly StaffMemberView[] };

/**
 * The whiteboard's columns, left to right, telling where each piece of work stands: waiting for a slot, worked on,
 * waiting for you, done and ready for your review, and a repeating task between its rounds.
 */
export const BOARD_COLUMNS = ['queued', 'working', 'waiting', 'review', 'next'] as const;

export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** A card on the whiteboard: a piece of work, who leads it, its step, and when its next round is due. */
export type BoardCard = {
  readonly task: TaskView;
  readonly people: readonly StaffMemberView[];
  readonly step?: string;
  readonly done: number;
  readonly total: number;
  /** When its next round is due, for a repeating task between rounds. */
  readonly at?: string;
};

/** One column of the whiteboard: its cards, the soonest round first in the "next" column, the latest first elsewhere. */
export type BoardLane = { readonly column: BoardColumn; readonly cards: readonly BoardCard[] };

const AT_WORK = new Set(['starting', 'working']);

/** What the floor shows of the work going on: poses, lights, hand-overs, the clock, the whiteboard and huddles. */
export class LivingFloor {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly taskTree: TaskTree,
  ) {}

  /** The pose of a person at their desk: what they do at work, waiting on the user or a colleague, or none. */
  poseOf(snapshot: OfficeSnapshot, person: StaffMemberView): Pose | undefined {
    const task = this.selectors.currentTaskOf(snapshot, person.id);
    if (!task) return undefined;
    if (AT_WORK.has(task.status)) return task.doing ?? 'thinking';
    if (task.status === 'waiting') return 'waiting';
    if (task.status !== 'idle') return undefined;
    const waits =
      this.selectors.needsReply(task) ||
      this.taskTree.colleaguesAwaited(snapshot, task).length > 0 ||
      task.parentTaskId !== undefined;
    return waits ? 'waiting' : undefined;
  }

  /** Whether a light shines over the person's desk: they wait for the user's approval or answer. */
  needsYou(snapshot: OfficeSnapshot, person: StaffMemberView): boolean {
    const task = this.selectors.currentTaskOf(snapshot, person.id);
    return task !== undefined && (task.status === 'waiting' || this.selectors.needsReply(task));
  }

  /** The work going from one person to another on the floor: an open sub-task given by someone to someone else. */
  handoffs(snapshot: OfficeSnapshot, floorId: string): Handoff[] {
    const seen = new Set<string>();
    return this.selectors.openTasksOnFloor(snapshot, floorId).flatMap((task) => {
      const parent = this.selectors.taskById(snapshot, task.parentTaskId);
      const from = this.selectors.personById(snapshot, parent?.staffId);
      const to = this.selectors.personById(snapshot, task.staffId);
      if (!from || !to || from.id === to.id || from.floorId !== floorId || to.floorId !== floorId)
        return [];
      const key = `${from.id}>${to.id}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ from, to, title: task.title }];
    });
  }

  /** The soonest round due on the floor: the next run of a repeating task that is not paused. */
  nextRound(snapshot: OfficeSnapshot, floorId: string): NextRound | undefined {
    const due = this.selectors.openTasksOnFloor(snapshot, floorId).flatMap((task) => {
      const at = task.repeat && !task.repeat.paused ? task.repeat.nextRunAt : undefined;
      return at ? [{ task, at }] : [];
    });
    return due.sort((a, b) => a.at.localeCompare(b.at))[0];
  }

  /** The whole minutes left until a round, one at the least while it is still to come, none once it is due. */
  minutesUntil(at: string, now: number): number {
    const left = Date.parse(at) - now;
    return left <= 0 ? 0 : Math.max(1, Math.round(left / 60_000));
  }

  /** A row for a piece of work: its playbook's step when it follows one, else the step its plan has under way. */
  private rowOf(task: TaskView): WhiteboardRow {
    const { playbook } = task;
    if (playbook && this.followsPlaybook(task)) {
      return {
        task,
        step: playbook.steps[playbook.step]!.title,
        done: playbook.step,
        total: playbook.steps.length,
      };
    }
    const step = task.plan.find((item) => item.status === 'in_progress')?.content;
    return {
      task,
      ...(step ? { step } : {}),
      done: task.plan.filter((item) => item.status === 'completed').length,
      total: task.plan.length,
    };
  }

  /**
   * What the whiteboard lists: the work going on on the floor, each with its step (its playbook's, or its plan's), the
   * longest first.
   */
  whiteboard(snapshot: OfficeSnapshot, floorId: string): WhiteboardRow[] {
    return this.selectors
      .openTasksOnFloor(snapshot, floorId)
      .filter(
        (task) =>
          AT_WORK.has(task.status) || task.status === 'waiting' || this.followsPlaybook(task),
      )
      .map((task) => this.rowOf(task))
      .sort((a, b) => b.total - a.total)
      .slice(0, WHITEBOARD_ROWS);
  }

  /** The task a piece of work belongs to: the first task up its line of sub-tasks. */
  private rootOf(snapshot: OfficeSnapshot, task: TaskView): TaskView {
    const parent = this.selectors.taskById(snapshot, task.parentTaskId);
    return parent ? this.rootOf(snapshot, parent) : task;
  }

  /** Two or more people at work on one piece of work at once, each huddle once. */
  huddles(snapshot: OfficeSnapshot, floorId: string): Huddle[] {
    const groups = new Map<string, { task: TaskView; people: Map<string, StaffMemberView> }>();
    for (const task of this.selectors.openTasksOnFloor(snapshot, floorId)) {
      const person = this.selectors.personById(snapshot, task.staffId);
      if (!person || !AT_WORK.has(task.status)) continue;
      const root = this.rootOf(snapshot, task);
      const group = groups.get(root.id) ?? { task: root, people: new Map() };
      group.people.set(person.id, person);
      groups.set(root.id, group);
    }
    return [...groups.values()]
      .filter((group) => group.people.size > 1)
      .map((group) => ({ task: group.task, people: [...group.people.values()] }));
  }

  /**
   * Where a piece of work stands on the whiteboard, or none when it is idle with nothing pending: a repeating task waiting
   * for its next round, work done and ready for your review, waiting for a slot, waiting for you, or worked on now.
   */
  boardColumnOf(task: TaskView): BoardColumn | undefined {
    if (task.review) return 'review';
    if (task.repeat && !task.repeat.paused && task.repeat.nextRunAt !== undefined) return 'next';
    if (task.status === 'queued') return 'queued';
    if (task.status === 'waiting' || this.selectors.needsReply(task)) return 'waiting';
    if (AT_WORK.has(task.status) || this.followsPlaybook(task)) return 'working';
    return undefined;
  }

  /** The card for a piece of work: its step, who leads it, and when its next round is due. */
  private cardOf(snapshot: OfficeSnapshot, task: TaskView): BoardCard {
    const row = this.rowOf(task);
    const lead = this.selectors.personById(snapshot, task.staffId);
    return {
      ...row,
      people: lead ? [lead] : [],
      ...(task.repeat?.nextRunAt !== undefined ? { at: task.repeat.nextRunAt } : {}),
    };
  }

  /**
   * The floor's whiteboard as a board: every main piece of work in the column where it stands, the columns left to right,
   * the soonest round first in the "next" column and the latest-touched first in the others. Sub-tasks are left to the
   * hand-over lines; idle work with nothing pending is left off.
   */
  floorBoard(snapshot: OfficeSnapshot, floorId: string): BoardLane[] {
    const cards = this.selectors.openTasksOnFloor(snapshot, floorId).flatMap((task) => {
      if (task.parentTaskId !== undefined) return [];
      const column = this.boardColumnOf(task);
      return column ? [{ column, card: this.cardOf(snapshot, task) }] : [];
    });
    return BOARD_COLUMNS.map((column) => ({
      column,
      cards: cards
        .filter((each) => each.column === column)
        .map((each) => each.card)
        .sort((a, b) => (column === 'next' ? String(a.at).localeCompare(String(b.at)) : 0)),
    }));
  }

  /** A countdown as minutes and seconds ("1:35"), or hours and minutes past an hour ("2 h 05"); never below zero. */
  countdownLabel(ms: number): string {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const two = (n: number) => String(n).padStart(2, '0');
    if (seconds >= 3600)
      return `${Math.floor(seconds / 3600)} h ${two(Math.floor((seconds % 3600) / 60))}`;
    return `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;
  }

  /** A task whose playbook still moves it on: going on even while it waits for you between steps. */
  private followsPlaybook(task: TaskView): boolean {
    return task.playbook !== undefined && task.playbook.state !== 'done';
  }
}
