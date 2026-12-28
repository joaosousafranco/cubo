import type { OfficeSnapshot, TaskView } from '../contract/OfficeSnapshot';
import type { TaskOutcome } from './Review';

/**
 * The one name every view gives where work stands, in the order the views rank it. Open work is never delivered: that
 * names the card or sign of someone whose task closed delivered. A presentation of the server's statuses, which it never
 * changes.
 */
export const TASK_STATES = [
  'needsYou',
  'failed',
  'readyForReview',
  'working',
  'queued',
  'delivered',
  'stopped',
] as const;

export type TaskState = (typeof TASK_STATES)[number];

/**
 * What a task that needs the user waits for: a permission to approve, a question to answer, a playbook step, or a message
 * (the user rewound it, and its next session starts from the user's next message).
 */
export const TASK_NEEDS = ['approve', 'question', 'step', 'message'] as const;

export type TaskNeed = (typeof TASK_NEEDS)[number];

/**
 * Why a working task's own turn is not running: it waits for its colleagues, its lead, its next round, its playbook or its
 * pull request to merge, or it is finishing (its turn ended and the office is making its review packet).
 */
export type WorkingOn =
  'colleagues' | 'lead' | 'nextRound' | 'playbook' | 'merge' | 'finishing' | 'watching';

/** Where a task stands, as every view names it; closed work names the ending its outcome records, when it records one. */
export type DisplayState =
  | { readonly state: 'queued'; readonly starting?: true }
  | { readonly state: 'working'; readonly on?: WorkingOn }
  | {
      readonly state: 'needsYou';
      readonly need: 'approve';
      readonly title: string;
      /** The characters of the title its card left off. */
      readonly titleCut?: number;
    }
  | { readonly state: 'needsYou'; readonly need: Exclude<TaskNeed, 'approve'> }
  | { readonly state: 'readyForReview' | 'failed' | 'stopped' }
  | { readonly state: 'closed'; readonly ending?: TaskOutcome };

/** The state a task shows in every view, read from its status and what it holds. */
export class TaskStates {
  /** The tasks that have an open sub-task, worked out once per snapshot's task list. */
  private readonly withOpenParts = new WeakMap<readonly TaskView[], ReadonlySet<string>>();

  /**
   * Where a task stands: queued (starting too), working (also while it waits for colleagues, its lead or its next round),
   * needs you (only when the user has something to do: a permission, a question, a playbook step or a message), ready for
   * review, failed or stopped; a pull request the office follows keeps it working until it merges and the task closes
   * delivered. The floor director's desk needs you only while it asks for a permission or a reply; else it shows working
   * until it fails or stops. Closed work gives the ending its outcome records (delivered, kept as a branch, or dropped),
   * and none when the office closed it without one: a sub-task that reported, failed work closed by hand, a fired
   * person's task.
   */
  displayStateOf(task: TaskView, snapshot: Pick<OfficeSnapshot, 'tasks'>): DisplayState {
    const deskAsks = task.pendingPermission !== undefined || (task.needsReply?.length ?? 0) > 0;
    if (task.desk && !deskAsks && (task.status === 'waiting' || task.status === 'idle'))
      return { state: 'working', on: 'watching' };
    switch (task.status) {
      case 'queued':
        return { state: 'queued' };
      case 'starting':
        return { state: 'queued', starting: true };
      case 'working':
        return { state: 'working' };
      case 'waiting':
        return this.waitingState(task);
      case 'failed':
        return { state: 'failed' };
      case 'stopped':
        return { state: 'stopped' };
      case 'closed':
        return task.outcome ? { state: 'closed', ending: task.outcome } : { state: 'closed' };
      case 'idle':
        return this.idleState(task, snapshot);
    }
  }

  /** The state's own name, with closed work named by its ending, else closed: what a label or a group says. */
  labelOf(display: DisplayState): TaskState | TaskOutcome | 'closed' {
    return display.state === 'closed' ? (display.ending ?? 'closed') : display.state;
  }

  private waitingState(task: TaskView): DisplayState {
    const request = task.pendingPermission;
    if (!request || request.question) return { state: 'needsYou', need: 'question' };
    const { title, titleCut } = request;
    return { state: 'needsYou', need: 'approve', title, ...(titleCut ? { titleCut } : {}) };
  }

  /**
   * A turn that ended: its pull request, what it asks, its packet (as the Review page lists it), or who or what it waits
   * for. A rewound task (it holds the recap its next session starts from) or one whose turn the user interrupted without
   * a follow-up waits for the user's message, unless its colleagues still work for it. Else it is finishing, until the
   * office makes its packet.
   */
  private idleState(task: TaskView, snapshot: Pick<OfficeSnapshot, 'tasks'>): DisplayState {
    if (task.following) return { state: 'working', on: 'merge' };
    if ((task.needsReply?.length ?? 0) > 0) return { state: 'needsYou', need: 'question' };
    if (task.review) return { state: 'readyForReview' };
    const playbook = task.playbook?.state;
    if (playbook === 'yourStep' || playbook === 'blocked')
      return { state: 'needsYou', need: 'step' };
    if (this.openPartsOf(snapshot.tasks).has(task.id))
      return { state: 'working', on: 'colleagues' };
    if (task.recap || task.turnInterrupted) return { state: 'needsYou', need: 'message' };
    if (task.parentTaskId) return { state: 'working', on: 'lead' };
    if (task.repeat)
      return task.repeat.paused ? { state: 'stopped' } : { state: 'working', on: 'nextRound' };
    if (playbook === 'running') return { state: 'working', on: 'playbook' };
    return { state: 'working', on: 'finishing' };
  }

  /** The ids of the tasks with an open sub-task in this list, worked out the first time it is asked. */
  private openPartsOf(tasks: readonly TaskView[]): ReadonlySet<string> {
    const known = this.withOpenParts.get(tasks);
    if (known) return known;
    const parents = new Set(
      tasks.flatMap((sub) =>
        sub.parentTaskId && sub.status !== 'closed' ? [sub.parentTaskId] : [],
      ),
    );
    this.withOpenParts.set(tasks, parents);
    return parents;
  }
}
