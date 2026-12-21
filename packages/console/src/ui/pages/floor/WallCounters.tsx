import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { LivingFloor } from '../../../domain/models/LivingFloor';
import type { BoardColumn } from '../../../domain/models/OfficeSelectors';
import { useOfficeView } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { cn } from '../../components/primitives/utils';

/** The counters always shown, in the order they read; failed work shows only when there is some. */
const SHOWN = ['working', 'needsYou', 'readyForReview', 'queued'] as const;

/** A counter's colour when it counts something: warm for what wants the user, red for what failed. */
const TONE: Partial<Record<BoardColumn, string>> = {
  needsYou: 'border-warning/70 [&>b]:text-warning',
  failed: 'border-destructive/70 [&>b]:text-destructive',
};

const COUNTER = 'flex items-baseline gap-1 rounded-md border bg-card/95 px-2 py-1 shadow-xs';

/** The minutes to the next round, ticking here alone so the counters around it are not drawn again. */
function NextRound({ at }: { at: string }) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  const minutes = livingFloor.minutesUntil(at, useNow(30_000));
  return (
    <li className={COUNTER}>
      <b className="tabular-nums">
        {minutes === 0
          ? t('floor.counters.nextDue')
          : t('floor.counters.nextIn', { count: minutes })}
      </b>
      {t('floor.counters.next')}
    </li>
  );
}

/**
 * The wall's counters in words: how much work is going on, needs you, waits for review and is queued, as the whiteboard's
 * columns and the floor list count it, and when the next round is due. The legend explains the scene's other signs.
 */
export function WallCounters({ floorId }: { floorId: string }) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  const { lanes, round } = useOfficeView((snapshot) => ({
    lanes: livingFloor.floorBoard(snapshot, floorId),
    round: livingFloor.nextRound(snapshot, floorId)?.at,
  }));
  // The board has a lane for every column, so each counter finds its own.
  const countOf = (column: BoardColumn) =>
    lanes.find((lane) => lane.column === column)!.cards.length;
  const columns: readonly BoardColumn[] = countOf('failed') > 0 ? [...SHOWN, 'failed'] : SHOWN;
  return (
    <ul
      aria-label={t('floor.counters.label')}
      className="pointer-events-auto flex flex-wrap justify-end gap-1.5 text-xs text-muted-foreground"
    >
      {columns.map((column) => {
        const count = countOf(column);
        return (
          <li key={column} data-counter={column} className={cn(COUNTER, count > 0 && TONE[column])}>
            <b className="text-sm text-foreground tabular-nums">{count}</b>
            {t(`floor.counters.${column}`, { count })}
          </li>
        );
      })}
      {round && <NextRound at={round} />}
    </ul>
  );
}
