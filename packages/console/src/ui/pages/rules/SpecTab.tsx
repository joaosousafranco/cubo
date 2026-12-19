import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { MAX_CAPABILITIES } from '@cubo/contract/kernel/Spec';
import { ListChecks, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../../components/primitives/button';
import { SpecCapabilityCard } from './SpecCapabilityCard';
import { SpecCapabilityForm } from './SpecCapabilityForm';
import { useSpecCommand } from './useSpecCommand';

/**
 * A floor's living spec: what its product does, as capabilities with their requirements and when/then scenarios. The
 * proposals waiting for you come first, then the kept capabilities by name.
 */
export function SpecTab({ floor }: { floor: FloorView }) {
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const add = useSpecCommand();
  const [adding, setAdding] = useState(false);
  const capabilities = snapshot.spec.filter((capability) => capability.floorId === floor.id);
  const proposals = capabilities.filter((capability) => !capability.kept);
  const kept = capabilities
    .filter((capability) => capability.kept)
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <p className="flex-1 text-sm text-muted-foreground">{t('spec.hint')}</p>
        {!adding && capabilities.length > 0 && (
          <Button
            disabled={capabilities.length >= MAX_CAPABILITIES}
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden />
            {t('spec.addCapability')}
          </Button>
        )}
      </div>
      {adding && (
        <SpecCapabilityForm
          label={t('spec.addCapability')}
          failure={add.failure}
          onSave={(input) => add.send('spec.addCapability', { floorId: floor.id, ...input })}
          onDone={() => {
            add.clear();
            setAdding(false);
          }}
        />
      )}
      {proposals.length > 0 && (
        <section aria-label={t('spec.proposals')} className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t('spec.proposals')}</h2>
          <ul className="flex flex-col gap-2">
            {proposals.map((capability) => (
              <SpecCapabilityCard key={capability.id} capability={capability} />
            ))}
          </ul>
        </section>
      )}
      {kept.length > 0 && (
        <section aria-label={t('spec.kept')} className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t('spec.kept')}</h2>
          <ul className="flex flex-col gap-2">
            {kept.map((capability) => (
              <SpecCapabilityCard key={capability.id} capability={capability} />
            ))}
          </ul>
        </section>
      )}
      {capabilities.length === 0 && !adding && (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <ListChecks aria-hidden className="size-5" />
          <p>{t('spec.none')}</p>
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            {t('spec.addCapability')}
          </Button>
        </div>
      )}
    </div>
  );
}
