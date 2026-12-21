import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowUpToLine, ChevronDown, Clock } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeView } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { cn } from '../../components/primitives/utils';
import { StartingTaskRow, useStartingTasks } from '../work/StartingTasks';

/**
 * Tasks the office is still starting, and queued tasks, oldest first. Over the office view it floats in the corner; on the
 * board it takes its place in the page, above the clock and the whiteboard, so it covers neither.
 */
export function QueueTray({
  floorId,
  inline = false,
}: {
  floorId: string;
  /** Laid out with the page rather than floating over it. */
  inline?: boolean;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  // Only what the tray shows, so it draws again when the queue changes, not on every change of the office.
  const queued = useOfficeView((snapshot) =>
    selectors.queuedOnFloor(snapshot, floorId).map((task) => ({
      task,
      person: task.staffId
        ? (selectors.personById(snapshot, task.staffId)?.name ?? '…')
        : undefined,
      type: selectors.agentTypeById(snapshot, task.agentTypeId)?.title ?? task.agentTypeId,
    })),
  );
  const drawer = useDrawer();
  const { run } = useInjection(OfficeStore);
  const starting = useStartingTasks(floorId);
  if (queued.length === 0 && starting.length === 0) return null;
  return (
    <aside
      aria-label={t('state.queued')}
      className={cn(
        'flex flex-col gap-2 rounded-xl border bg-card/95 p-3',
        inline ? 'w-full sm:w-72' : 'absolute top-4 left-4 z-10 w-72 shadow-md backdrop-blur',
      )}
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
          title={`${t('state.queued')} · ${queued.length}`}
          items={queued.map(({ task, person, type }, index) => ({
            id: task.id,
            title: task.title,
            next: task.prioritisedAt !== undefined,
            // The first task made next is already the next to start.
            makeNext:
              index === 0 && task.prioritisedAt
                ? undefined
                : () => void run('tasks.prioritise', { taskId: task.id }),
            waiting:
              person !== undefined
                ? t('floor.queuedFor', { name: person })
                : t('tasks.queuedFor', { type }),
            open: () => drawer.open({ staffId: task.staffId, taskId: task.id }),
          }))}
        />
      )}
    </aside>
  );
}

type QueuedItem = {
  readonly id: string;
  readonly title: string;
  readonly waiting: string;
  /** Made next by the user. */
  readonly next: boolean;
  readonly open: () => void;
  /** Left out for the task already the next to start. */
  readonly makeNext?: () => void;
};

/** The waiting tasks, folded away until the user opens them so a long queue does not cover the floor. */
function QueuedList({ title, items }: { title: string; items: readonly QueuedItem[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section className="flex flex-col gap-2">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-center gap-2 rounded-md text-xs font-semibold tracking-wide text-muted-foreground uppercase hover:text-foreground"
        >
          <Clock className="size-3.5" aria-hidden />
          <span className="flex-1 text-left">{title}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
      </h3>
      <ul id={listId} hidden={!open} className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-1">
            <button
              type="button"
              className="min-w-0 flex-1 cursor-pointer rounded-md px-2 py-1.5 text-left hover:bg-accent"
              onClick={item.open}
            >
              <span className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium">{item.title}</span>
                {item.next && (
                  <Badge variant="secondary" className="shrink-0">
                    {t('floor.next')}
                  </Badge>
                )}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{item.waiting}</span>
            </button>
            {item.makeNext && (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('floor.makeNext', { title: item.title })}
                title={t('floor.makeNext', { title: item.title })}
                onClick={item.makeNext}
              >
                <ArrowUpToLine aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
