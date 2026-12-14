import type { TaskView } from '#shared/contract/OfficeSnapshot';

import { hereForOneTask, personById } from '../../domain/models/Selectors';
import { useDialogs } from '../dialogs/DialogsContext';
import { useCommand, useSnapshot } from './OfficeHooks';

const NOT_CLOSABLE = new Set(['starting', 'working', 'waiting', 'closed']);

/** Whether a task can be closed: it is not running now, and not closed already. */
export function canClose(task: TaskView): boolean {
  return !NOT_CLOSABLE.has(task.status);
}

/**
 * Closes a task the way every place that offers it does. Someone hired for this task alone leaves with it, and a task's
 * copy goes with it, so closing such a task asks first.
 */
export function useCloseTask(): (task: TaskView) => void {
  const run = useCommand();
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  return (task) => {
    const person = personById(snapshot, task.staffId);
    if ((person && hereForOneTask(snapshot, person)) || task.copy) openDialog({ kind: 'closeTask', taskId: task.id });
    else void run('tasks.close', { taskId: task.id });
  };
}
