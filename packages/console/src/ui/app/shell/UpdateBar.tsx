import { useInjection } from '@jsfsi-core/ts-react';
import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BuildWatch } from '../../../domain/services/build-watch/BuildWatch';
import { Button } from '../../components/primitives/button';
import { useOfficeView } from '../OfficeHooks';

/**
 * When the office was updated while this tab was open, the tab reloads itself; while the person is writing in a box or
 * has a dialog open it says so here instead, with a button to reload when they are ready.
 */
export function UpdateBar() {
  const { t } = useTranslation();
  const watch = useInjection(BuildWatch);
  const buildId = useOfficeView((snapshot) => snapshot.buildId);
  const [offered, setOffered] = useState(false);

  useEffect(() => {
    if (watch.see(buildId) === 'offer') setOffered(true);
  }, [watch, buildId]);

  if (!offered) return null;
  return (
    <p role="status" className="flex items-center justify-center gap-2 bg-primary/10 py-1 text-xs">
      {t('app.updated')}
      <span aria-hidden>·</span>
      <Button
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs has-[>svg]:px-0"
        onClick={() => watch.reload()}
      >
        <RefreshCw aria-hidden className="size-3" />
        {t('app.reload')}
      </Button>
    </p>
  );
}
