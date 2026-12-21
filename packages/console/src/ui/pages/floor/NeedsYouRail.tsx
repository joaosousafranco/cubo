import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { BellRing, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import { type Ref, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useOfficeView } from '../../app/OfficeHooks';
import { DecideList } from '../../components/attention/DecideList';
import { Button } from '../../components/primitives/button';
import { cn } from '../../components/primitives/utils';

/** What the rail counts: the floor's tasks that need you and those that failed, as the wall and the floor list count them. */
function useRailCount(floorId: string): { readonly needsYou: number; readonly failed: number } {
  const selectors = useInjection(OfficeSelectors);
  return useOfficeView((snapshot) => {
    const { needsYou, failed } = selectors.floorActivity(snapshot, floorId);
    return { needsYou, failed };
  });
}

/** " · 1 failed" after the count, while something failed; nothing otherwise. */
function failedText(t: TFunction, failed: number): string {
  return failed > 0 ? ` · ${t('floor.rail.failed', { count: failed })}` : '';
}

type RailProps = {
  /** The id its button names as what it controls. */
  id?: string;
  floorId: string;
  /** Shown over the view (a narrow screen, or opened from its button), not docked beside it. */
  over: boolean;
  onPick: (task: TaskView) => void;
  onFold: () => void;
  onClose: () => void;
} & (
  | { folded?: false; onDock?: never }
  | {
      /** Folded by the user: its header docks it again, with onDock, instead of folding it. */
      folded: boolean;
      onDock: () => void;
    }
);

/**
 * Everything on this floor that waits on the user, the newest first, each card acting as the bell's own does; with nothing
 * waiting, the floor's work ready for review. Docked on the right of a floor wide enough for it (its own width, so an open side pane counts); as a panel over the view when `over`.
 * Its count is of tasks, as the wall's counters and the floor list count them: identical permissions share one card but
 * each asking task counts, and failed tasks follow as "· n failed". It draws again only when its decisions, its counts or
 * its packets change.
 */
export function NeedsYouRail(props: RailProps) {
  const { id, floorId, over, onPick, onFold, onClose } = props;
  const attention = useInjection(Attention);
  const { t } = useTranslation();
  const decisions = useOfficeView((snapshot) => attention.floorDecisions(snapshot, floorId));
  const { needsYou, failed } = useRailCount(floorId);
  const ready = useOfficeView((snapshot) => attention.floorReady(snapshot, floorId));
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Opened over the view, the rail takes focus, so the keyboard lands in it, and shows the top of its list, the newest
  // first, not where it was last scrolled to; Escape closes it again.
  useEffect(() => {
    if (!over) return;
    panel.current?.focus();
    list.current!.scrollTop = 0;
  }, [over]);
  return (
    <aside
      ref={panel}
      id={id}
      tabIndex={-1}
      onKeyDown={
        over
          ? (event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              onClose();
            }
          : undefined
      }
      aria-label={t('floor.rail.title')}
      className={cn(
        'w-80 max-w-full shrink-0 flex-col border-l bg-card outline-none',
        over
          ? 'absolute inset-y-0 right-0 z-30 flex shadow-xl @max-2xl:top-14 @max-2xl:rounded-tl-lg @max-2xl:border-t @4xl:static @4xl:z-auto @4xl:shadow-none'
          : 'hidden @4xl:flex',
      )}
    >
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
        <h2 className="flex flex-1 items-center gap-2 text-sm font-semibold">
          {t('floor.rail.title')}
          {needsYou > 0 && (
            <span className="rounded-full bg-warning px-1.5 text-xs leading-5 font-semibold text-warning-foreground tabular-nums">
              {needsYou}
            </span>
          )}
          {failed > 0 && (
            <span className="text-xs font-semibold text-destructive">{failedText(t, failed)}</span>
          )}
        </h2>
        {props.folded ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('floor.rail.dock')}
            title={t('floor.rail.dock')}
            className="hidden @4xl:inline-flex"
            // The dock button goes once the rail docks, so focus moves from it to the rail's own panel.
            onClick={() => {
              props.onDock();
              panel.current?.focus();
            }}
          >
            <PanelRightOpen />
          </Button>
        ) : (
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
        )}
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
        listRef={list}
      />
    </aside>
  );
}

/**
 * The folded rail: "Needs you · n" over the view, n counting tasks as the rail's heading does, and "· n failed" while
 * something failed (a floor with only a failure reads "Needs you · 1 failed"); opening the rail.
 */
export function NeedsYouButton({
  ref,
  floorId,
  folded,
  expanded = false,
  controls,
  onOpen,
}: {
  ref?: Ref<HTMLButtonElement>;
  floorId: string;
  /** Folded by the user: shown at every width; else only where the floor is too narrow for the rail. */
  folded: boolean;
  /** Whether the rail it opens is open over the view. */
  expanded?: boolean;
  /** The rail's id, while it is on the page. */
  controls?: string | undefined;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const { needsYou, failed } = useRailCount(floorId);
  const warm = needsYou > 0 || failed > 0;
  const count =
    needsYou > 0 || failed === 0
      ? t('floor.rail.button', { count: needsYou })
      : t('floor.rail.title');
  return (
    <Button
      ref={ref}
      variant="outline"
      size="sm"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onOpen}
      className={cn(
        'pointer-events-auto shadow-sm',
        warm && 'border-warning',
        !folded && '@4xl:hidden',
      )}
    >
      <BellRing className={warm ? 'text-warning' : undefined} />
      {count}
      {failedText(t, failed)}
    </Button>
  );
}
