import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useRef, useState } from 'react';
import { OfficeSelectors } from '../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';
import { useDialogs } from '../components/dialogs/DialogsContext';
import { useSnapshot } from './OfficeHooks';

const NOT_CLOSABLE = new Set(['starting', 'working', 'waiting', 'closed']);

/**
 * Whether a task can be closed: it is not running now, and not closed already. The floor director's desk never closes by
 * hand: it stays open for as long as they are hired.
 */
export function canClose(task: TaskView): boolean {
  return !task.desk && !NOT_CLOSABLE.has(task.status);
}

export type CloseTask = {
  /** Closes the task, or asks first; ignored while a close is on its way. */
  readonly close: (task: TaskView) => void;
  /** A close is on its way to the office: offer no other until it answers. */
  readonly closing: boolean;
};

/**
 * Closes a task the way every place that offers it does. Someone hired for this task alone leaves with it, and a task's
 * copy goes with it, so closing such a task asks first. A second close before the first answers sends nothing.
 */
export function useCloseTask(): CloseTask {
  const selectors = useInjection(OfficeSelectors);
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  const sending = useRef(false);
  const [closing, setClosing] = useState(false);
  const close = (task: TaskView) => {
    if (sending.current) return;
    const person = selectors.personById(snapshot, task.staffId);
    if ((person && selectors.hereForOneTask(snapshot, person)) || task.copy) {
      openDialog({ kind: 'closeTask', taskId: task.id });
      return;
    }
    sending.current = true;
    setClosing(true);
    void run('tasks.close', { taskId: task.id }).then(() => {
      sending.current = false;
      setClosing(false);
    });
  };
  return { close, closing };
}
