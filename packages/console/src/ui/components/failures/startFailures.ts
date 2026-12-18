import type { TaskStartView } from '@cubo/contract/contract/OfficeSnapshot';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { TFunction } from 'i18next';
import { toast } from 'sonner';

import type { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { failureMessage } from './failureMessage';

/**
 * Tells what went wrong when a task started in the background: why it did not start, or which pieces of it did not. How
 * each task found its person comes as the office's notice, and a start the user cancelled says nothing.
 */
export function tellStartFailures(
  [start, failure]: Result<TaskStartView, OfficeFailure>,
  t: TFunction,
): void {
  if (failure) {
    if (failure.view.name !== 'TaskStartCancelledFailure')
      toast.error(failureMessage(failure.view, t));
    return;
  }
  for (const piece of start.notStarted)
    toast.error(t('toast.notStarted', { name: piece.name }), {
      description: failureMessage(piece.failure, t),
    });
}
