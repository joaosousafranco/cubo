import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { NewTask } from '../../domain/services/OfficeStore';
import { failureMessage } from '../failures/failureMessage';
import { useOfficeStore } from './OfficeHooks';

/**
 * Starts a task in the background, so the dialog can close at once. How each task found its person comes as the office's
 * notice; here only what went wrong is told. A start the user cancelled says nothing.
 */
export function useStartTask(): (task: NewTask) => Promise<void> {
  const store = useOfficeStore();
  const { t } = useTranslation();
  return useCallback(
    async (task) => {
      const [start, failure] = await store.startTask(task);
      if (failure) {
        if (failure.view.name !== 'TaskStartCancelledFailure') toast.error(failureMessage(failure.view, t));
        return;
      }
      for (const piece of start.notStarted)
        toast.error(t('toast.notStarted', { name: piece.name }), { description: failureMessage(piece.failure, t) });
    },
    [store, t],
  );
}
