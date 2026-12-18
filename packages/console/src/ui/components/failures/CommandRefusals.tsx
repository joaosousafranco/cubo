import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from './failureMessage';

/** Tells the reader, in their words, each time the office refuses a command they asked for; it draws nothing. */
export function CommandRefusals(): null {
  const office = useInjection(OfficeStore);
  const { t } = useTranslation();
  useEffect(
    () => office.subscribeRefusals((failure) => toast.error(failureMessage(failure.view, t))),
    [office, t],
  );
  return null;
}
