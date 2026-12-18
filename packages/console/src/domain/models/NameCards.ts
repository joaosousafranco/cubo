import type {
  OfficeSnapshot,
  StaffMemberView,
  TaskStatusView,
} from '@cubo/contract/contract/OfficeSnapshot';

import type { CardTone, NameCard } from './NameCard.types';
import type { OfficeSelectors } from './OfficeSelectors';
import type { TaskTree } from './TaskTree';

const TONE: Readonly<Record<TaskStatusView, CardTone>> = {
  queued: 'quiet',
  starting: 'work',
  working: 'work',
  waiting: 'hand',
  idle: 'done',
  stopped: 'quiet',
  failed: 'failed',
  closed: 'quiet',
};

/** The line on a person's name card. */
export class NameCards {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly taskTree: TaskTree,
  ) {}

  /**
   * The line on a person's name card, from their most pressing open task, else the task they still help on with their part
   * done; nobody without either has a line.
   */
  nameCard(snapshot: OfficeSnapshot, person: StaffMemberView): NameCard | undefined {
    const task =
      this.selectors.currentTaskOf(snapshot, person.id) ??
      this.selectors.helpingOn(snapshot, person.id);
    if (!task) return undefined;
    const parent = this.selectors.taskById(snapshot, task.parentTaskId);
    const tone = this.selectors.needsReply(task) ? 'hand' : TONE[task.status];
    return parent
      ? { tone, reportsTo: this.taskTree.workerName(snapshot, parent) }
      : { tone, title: task.title };
  }
}
