import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { agentTypeById, personById, queuedOnFloor } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { StartingTaskRow, useStartingTasks } from '../work/StartingTasks';

/** Tasks the office is still starting, and tasks waiting for someone to be free, oldest first. */
export function QueueTray({ floorId }: { floorId: string }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const drawer = useDrawer();
  const starting = useStartingTasks(floorId);
  const queued = queuedOnFloor(snapshot, floorId);
  if (queued.length === 0 && starting.length === 0) return null;
  return (
    <aside
      aria-label={t('floor.queue')}
      className="absolute top-4 left-4 z-10 flex w-72 flex-col gap-2 rounded-xl border bg-card/95 p-3 shadow-md backdrop-blur"
    >
      {starting.length > 0 && (
        <section aria-label={t('tasks.starting')} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('tasks.starting')} · {starting.length}
          </h3>
          {starting.map((start) => (
            <StartingTaskRow key={start.startId} start={start} compact />
          ))}
        </section>
      )}
      {queued.length > 0 && (
        <QueuedList
          title={`${t('floor.queue')} · ${queued.length}`}
          items={queued.map((task) => ({
            id: task.id,
            title: task.title,
            waiting: task.staffId
              ? t('floor.waitingFor', { name: personById(snapshot, task.staffId)?.name ?? '…' })
              : t('tasks.waitingFor', { type: agentTypeById(snapshot, task.agentTypeId)?.title ?? task.agentTypeId }),
            open: () => drawer.open({ staffId: task.staffId, taskId: task.id }),
          }))}
        />
      )}
    </aside>
  );
}

type QueuedItem = { readonly id: string; readonly title: string; readonly waiting: string; readonly open: () => void };

function QueuedList({ title, items }: { title: string; items: readonly QueuedItem[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <Clock className="size-3.5" />
        {title}
      </h3>
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left hover:bg-accent"
              onClick={item.open}
            >
              <span className="block truncate text-sm font-medium">{item.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{item.waiting}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
