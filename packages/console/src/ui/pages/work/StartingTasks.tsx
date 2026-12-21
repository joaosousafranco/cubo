import { useInjection } from '@jsfsi-core/ts-react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import type { StartingTask } from '../../../domain/models/OfficeState';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeSelector } from '../../app/OfficeHooks';
import { Button } from '../../components/primitives/button';

/** The tasks on a floor the office is still starting; drawn again only when they change. */
export function useStartingTasks(floorId: string): readonly StartingTask[] {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeSelector(
    (state) => state.starting.filter((start) => start.floorId === floorId),
    (a, b) => selectors.sameItems(a, b),
  );
}

/** The first line of the prompt stands in for the task's name until the office has named it. */
export function startingTitle(start: StartingTask): string {
  return start.prompt.trim().split('\n')[0]!.slice(0, 80);
}

/** One task the office is still starting: what it is doing about it, and a way to cancel it. */
export function StartingTaskRow({ start, compact }: { start: StartingTask; compact?: boolean }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const title = startingTitle(start);
  const phase = start.cancelling
    ? t('tasks.startingCancelling')
    : start.target.kind === 'auto'
      ? t('tasks.startingPicking')
      : t('tasks.startingPreparing');
  return (
    <div
      role="status"
      className={compact ? 'flex items-center gap-2' : 'flex items-center gap-3 px-4 sm:px-6 py-3'}
    >
      <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground">{phase}</p>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={start.cancelling}
        aria-label={t('tasks.startingCancelLabel', { title })}
        onClick={() => void store.cancelStart(start.startId)}
      >
        {t('tasks.startingCancel')}
      </Button>
    </div>
  );
}

/** The Starting group at the top of the Tasks page. */
export function StartingTasks({ floorId }: { floorId: string }) {
  const { t } = useTranslation();
  const starting = useStartingTasks(floorId);
  if (starting.length === 0) return null;
  return (
    <section aria-label={t('tasks.starting')} className="border-b">
      <h2 className="px-4 sm:px-6 pt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('tasks.starting')} · {starting.length}
      </h2>
      {starting.map((start) => (
        <StartingTaskRow key={start.startId} start={start} />
      ))}
    </section>
  );
}
