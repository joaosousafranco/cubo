import type { DesignView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ExternalLink, LayoutTemplate, Presentation, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';

/** A design's title, who drew it and how often, the task it belongs to, and letting it go (asked twice). */
export function DesignHeader({ design }: { design: DesignView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const task = selectors.taskById(useSnapshot(), design.taskId);
  const [deleting, setDeleting] = useState(false);
  const Icon = design.kind === 'mockup' ? LayoutTemplate : Presentation;
  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold">{design.title}</h2>
        <p className="truncate text-xs text-muted-foreground">
          {t(`designs.kind.${design.kind}`)} ·{' '}
          {t('designs.drawnBy', { name: design.by, count: design.version })}
        </p>
      </div>
      {task && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigate(`/floors/${task.floorId}/tasks/${task.id}`)}
        >
          <ExternalLink />
          {t('designs.openTask')}
        </Button>
      )}
      {deleting ? (
        <>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('designs.remove', { designId: design.id })}
          >
            {t('designs.deleteForGood')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
            {t('designs.keep')}
          </Button>
        </>
      ) : (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('designs.delete')}
          title={t('designs.delete')}
          onClick={() => setDeleting(true)}
        >
          <Trash2 />
        </Button>
      )}
    </header>
  );
}
