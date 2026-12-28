import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { cutText } from '../../components/drawer/cutText';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';

/** Everything done under your name on a floor, newest first, each on its task. */
export function ActingTab({ floor }: { floor: FloorView }) {
  const selectors = useInjection(OfficeSelectors);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const acts = snapshot.acting.filter((act) => act.floorId === floor.id);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('acting.hint')}</p>
      {acts.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('acting.none')}
        </p>
      ) : (
        <ul aria-label={t('acting.list')} className="divide-y rounded-lg border bg-card">
          {acts.map((act) => {
            const task = selectors.taskById(snapshot, act.taskId);
            const person = selectors.personById(snapshot, act.staffId);
            const open = task && task.status !== 'closed';
            return (
              <li key={act.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                <div className="flex min-w-48 flex-1 flex-col gap-0.5">
                  <span className="font-mono text-sm break-all">
                    {cutText(t, act.title, act.titleCut)}
                  </span>
                  {act.partlyUnread && (
                    <span className="text-xs font-medium">{t('attention.partlyUnread')}</span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {t(`autonomy.kinds.${act.kind}`)} · {person ? `${person.name} ` : ''}
                    {t('acting.on', { task: act.taskTitle })}
                  </span>
                </div>
                <Badge
                  variant={
                    act.level === 'go' ? 'secondary' : act.level === 'tell' ? 'warning' : 'outline'
                  }
                >
                  {t(`acting.${act.level}`)}
                </Badge>
                <time dateTime={act.at} className="text-xs text-muted-foreground tabular-nums">
                  {new Date(act.at).toLocaleString(i18n.language, {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </time>
                {open && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => drawer.open({ staffId: task.staffId, taskId: task.id })}
                  >
                    {t('acting.open', { task: act.taskTitle })}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
