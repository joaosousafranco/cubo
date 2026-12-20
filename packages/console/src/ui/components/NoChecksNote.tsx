import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { Repeats } from '../../domain/models/Repeats';
import { useSnapshot } from '../app/OfficeHooks';

/**
 * Why a task that finishes on its own still waits for the user: the floor has no checks yet, and work ships without the
 * user only once a check passed. Shows nothing on a floor with a check; `force` shows it whatever the floor has now (a
 * packet the office ran no check on).
 */
export function NoChecksNote({ floorId, force = false }: { floorId: string; force?: boolean }) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  if (!force && repeats.floorChecks(snapshot, floorId).length > 0) return null;
  return (
    <p className="text-xs text-pretty text-muted-foreground">
      <span className="font-medium">{t('finish.noChecks')}</span> {t('finish.noChecksWhy')}{' '}
      <Link to={`/floors/${floorId}/rules`} className="underline underline-offset-2">
        {t('finish.addChecks')}
      </Link>
    </p>
  );
}
