import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from './failureMessage';

/**
 * Tells the reader, in their words, each time the office refuses a command they asked for; it draws nothing. A repeat of
 * a refusal, for the same app, replaces the notice already there.
 */
export function CommandRefusals(): null {
  const office = useInjection(OfficeStore);
  const { t } = useTranslation();
  useEffect(
    () =>
      office.subscribeRefusals((failure, appId = '') => {
        const message = failureMessage(failure.view, t);
        toast.error(message, { id: `refusal:${appId}:${message}` });
      }),
    [office, t],
  );
  return null;
}
