import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { BellRing, PanelRightClose, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useOfficeView } from '../../app/OfficeHooks';
import { DecideList } from '../../components/attention/DecideList';
import { Button } from '../../components/primitives/button';
import { cn } from '../../components/primitives/utils';

/**
 * Everything on this floor that waits on the user, the newest first, each card acting as the bell's own does; with nothing
 * waiting, the floor's work ready for review. Docked on the right of a floor wide enough for it (its own width, so an open side pane counts); as a panel over the view when `over`.
 * Its count is of tasks, as the wall's counter and the floor list count what needs you: identical permissions share one
 * card but each asking task counts. It draws again only when its decisions, its count or its packets change.
 */
export function NeedsYouRail({
  floorId,
  over,
  onPick,
  onFold,
  onClose,
}: {
  floorId: string;
  /** Shown over the view (a narrow screen, or opened from its button), not docked beside it. */
  over: boolean;
  onPick: (task: TaskView) => void;
  onFold: () => void;
  onClose: () => void;
}) {
  const attention = useInjection(Attention);
  const { t } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  const decisions = useOfficeView((snapshot) => attention.floorDecisions(snapshot, floorId));
  const count = useOfficeView((snapshot) => selectors.floorActivity(snapshot, floorId).needsYou);
  const ready = useOfficeView((snapshot) => attention.floorReady(snapshot, floorId));
  return (
    <aside
      aria-label={t('floor.rail.title')}
      className={cn(
        'w-80 max-w-full shrink-0 flex-col border-l bg-card',
        over
          ? 'absolute inset-y-0 right-0 z-30 flex shadow-xl @4xl:static @4xl:z-auto @4xl:shadow-none'
          : 'hidden @4xl:flex',
      )}
    >
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <h2 className="flex flex-1 items-center gap-2 text-sm font-semibold">
          {t('floor.rail.title')}
          {count > 0 && (
            <span className="rounded-full bg-warning px-1.5 text-xs leading-5 font-semibold text-warning-foreground tabular-nums">
              {count}
            </span>
          )}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('floor.rail.fold')}
          title={t('floor.rail.fold')}
          className="hidden @4xl:inline-flex"
          onClick={onFold}
        >
          <PanelRightClose />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('floor.rail.close')}
          title={t('floor.rail.close')}
          className="@4xl:hidden"
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      <DecideList
        decisions={decisions}
        ready={decisions.length === 0 ? ready : []}
        onOpened={onClose}
        empty={t('floor.rail.empty')}
        label={t('floor.rail.label')}
        onPick={onPick}
      />
    </aside>
  );
}

/** The folded rail: "Needs you · n" over the view, n counting tasks as the rail's heading does; opening the rail. */
export function NeedsYouButton({
  floorId,
  folded,
  onOpen,
}: {
  floorId: string;
  /** Folded by the user: shown at every width; else only where the floor is too narrow for the rail. */
  folded: boolean;
  onOpen: () => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const count = useOfficeView((snapshot) => selectors.floorActivity(snapshot, floorId).needsYou);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onOpen}
      className={cn(
        'pointer-events-auto shadow-sm',
        count > 0 && 'border-warning',
        !folded && '@4xl:hidden',
      )}
    >
      <BellRing className={count > 0 ? 'text-warning' : undefined} />
      {t('floor.rail.button', { count })}
    </Button>
  );
}
