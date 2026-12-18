import type { WorkshopKind } from '@cubo/contract/kernel/Workshops';
import { PenLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDialogs } from '../dialogs/DialogsContext';
import { Button } from '../primitives/button';

/** The workshops of one kind still writing, to go back to; nothing when there are none. */
export function WorkshopsList({ kind }: { kind: WorkshopKind }) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const workshops = (useSnapshot().workshops ?? []).filter((workshop) => workshop.kind === kind);
  if (workshops.length === 0) return null;
  return (
    <section
      aria-label={t('workshops.beingWritten')}
      className="flex flex-col gap-2 rounded-lg border bg-card p-3"
    >
      <h2 className="text-sm font-medium">{t('workshops.beingWritten')}</h2>
      <ul className="flex flex-col gap-1">
        {workshops.map((workshop) => (
          <li key={workshop.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">
              {workshop.title}
              {workshop.working && (
                <span className="ml-2 text-xs text-muted-foreground">{t('workshops.writing')}</span>
              )}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                openDialog({
                  kind: 'workshop',
                  workshopKind: workshop.kind,
                  workshopId: workshop.id,
                })
              }
            >
              <PenLine />
              {t('workshops.open')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
