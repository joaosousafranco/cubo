import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from './failureMessage';
import { raiseNotice } from './raiseNotice';

/**
 * Tells the reader, in their words, each time the office refuses a command they asked for; it draws nothing. A repeat of
 * a refusal, for the same app, never adds a second notice.
 */
export function CommandRefusals(): null {
  const office = useInjection(OfficeStore);
  const { t } = useTranslation();
  useEffect(
    () =>
      office.subscribeRefusals((failure, appId = '') => {
        const message = failureMessage(failure.view, t);
        raiseNotice(`refusal:${appId}:${message}`, message);
      }),
    [office, t],
  );
  return null;
}
