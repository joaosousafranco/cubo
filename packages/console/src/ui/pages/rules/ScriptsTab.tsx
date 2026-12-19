import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { FileCode } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSnapshot } from '../../app/OfficeHooks';
import { KeptScriptCard } from './KeptScriptCard';

/**
 * The scripts a floor keeps: the proposals waiting for you, then the kept scripts its tasks see, its own and those of every
 * floor. Every new task on the floor starts with the list of kept ones.
 */
export function ScriptsTab({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const proposals = snapshot.scripts.filter(
    (script) => !script.kept && script.floorId === floor.id,
  );
  const kept = snapshot.scripts.filter(
    (script) => script.kept && (script.scope === 'global' || script.floorId === floor.id),
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('scripts.hint')}</p>
      {proposals.length > 0 && (
        <section aria-label={t('scripts.proposals')} className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t('scripts.proposals')}</h2>
          <ul className="flex flex-col gap-2">
            {proposals.map((script) => (
              <KeptScriptCard key={script.id} script={script} />
            ))}
          </ul>
        </section>
      )}
      {kept.length === 0 ? (
        <p className="flex items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <FileCode aria-hidden className="size-4" />
          {t('scripts.none')}
        </p>
      ) : (
        <section aria-label={t('scripts.kept')} className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t('scripts.kept')}</h2>
          <ul className="flex flex-col gap-2">
            {kept.map((script) => (
              <KeptScriptCard key={script.id} script={script} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
