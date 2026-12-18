import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { Button } from '../../components/primitives/button';
import { PageHeader } from '../PageHeader';
import { HarnessCard } from './HarnessCard';

export function HarnessesPage() {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('harnesses.title')}
        subtitle={t('harnesses.subtitle')}
        about={t('harnesses.about')}
        actions={
          <Button onClick={() => openDialog({ kind: 'harness' })}>
            <Plus />
            {t('harnesses.create')}
          </Button>
        }
      />
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-1 gap-4 overflow-auto p-4 sm:p-6 md:grid-cols-2 xl:grid-cols-3">
        {snapshot.harnesses.map((harness) => (
          <HarnessCard key={harness.id} harness={harness} />
        ))}
      </div>
    </div>
  );
}
