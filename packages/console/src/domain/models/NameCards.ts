import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';

import type { NameCard } from './NameCard.types';
import type { OfficeSelectors } from './OfficeSelectors';
import type { TaskTree } from './TaskTree';

/** The line on a person's name card. */
export class NameCards {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly taskTree: TaskTree,
  ) {}

  /**
   * The line on a person's name card, from their most pressing open task, else the task they still help on with their part
   * done, tinted by the person's state: whom the work is with while it is with someone, else its title or its lead; nobody without either has a line.
   */
  nameCard(snapshot: OfficeSnapshot, person: StaffMemberView): NameCard | undefined {
    const task = this.selectors.cardTaskOf(snapshot, person.id);
    if (!task) return undefined;
    const state = this.selectors.cardStateOf(snapshot, task);
    const detail = this.taskTree.stateDetailOf(snapshot, task);
    if (detail?.kind === 'with') return { state, with: detail };
    const parent = this.selectors.taskById(snapshot, task.parentTaskId);
    return parent
      ? { state, reportsTo: this.taskTree.workerName(snapshot, parent) }
      : { state, title: task.title };
  }
}
