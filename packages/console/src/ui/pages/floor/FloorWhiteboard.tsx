import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { CircleAlert, Clock, Eye, Hand, type LucideIcon, Play, RefreshCw, X } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { type BoardCard, LivingFloor } from '../../../domain/models/LivingFloor';
import type { BoardColumn } from '../../../domain/models/OfficeSelectors';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { TaskTree } from '../../../domain/models/TaskTree';
import { useOfficeView, useSnapshot } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { useDock } from '../../components/dock/DockControl';
import { withPerson } from '../../components/dock/DockState';
import { stateText } from '../../components/people/StatusBadge';
import { Button } from '../../components/primitives/button';

/** The icon over each column, telling at a glance where the work in it stands. Shared with the views that draw a board. */
export const COLUMN_ICONS: Readonly<Record<BoardColumn, LucideIcon>> = {
  queued: RefreshCw,
  working: Play,
  needsYou: Hand,
  failed: CircleAlert,
  readyForReview: Eye,
  next: Clock,
};

/** A column's name: the state of the work in it, or, for repeating work between rounds, the next round. */
export function columnKey(
  column: BoardColumn,
): 'living.board.col.next' | `state.${Exclude<BoardColumn, 'next'>}` {
  return column === 'next' ? 'living.board.col.next' : `state.${column}`;
}

/**
 * What stands out on a card: what it needs from you, its next round counting down, the step its plan is at, or where its
 * task stands, with what follows it in every view (whom it is with, that it is finishing).
 */
function CardDetail({ card, now }: { card: BoardCard; now: number }) {
  const livingFloor = useInjection(LivingFloor);
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const { display, detail } = useOfficeView((snapshot) => ({
    display: selectors.displayStateOf(snapshot, card.task),
    detail: taskTree.stateDetailOf(snapshot, card.task),
  }));
  if (display.state === 'needsYou') return <>{stateText(t, display)}</>;
  if (card.at !== undefined)
    return (
      <>{t('bubble.nextRound', { time: livingFloor.countdownLabel(Date.parse(card.at) - now) })}</>
    );
  if (card.step)
    return <>{t('living.step', { step: card.step, done: card.done, total: card.total })}</>;
  return <>{stateText(t, display, detail)}</>;
}

/** One piece of work on the board: its title, who leads it, and its detail; a lead's card peeks at their work. */
function Card({ card, now }: { card: BoardCard; now: number }) {
  const { t } = useTranslation();
  const { change } = useDock();
  const lead = card.people[0];
  const owner = card.people.map((person) => person.name).join(', ') || t('living.board.nobody');
  const body = (
    <>
      <span className="block truncate font-medium">{card.task.title}</span>
      <span className="block truncate text-muted-foreground">{owner}</span>
      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-brand">
        {card.at !== undefined && <Clock className="size-3 shrink-0" aria-hidden />}
        <span className="truncate">
          <CardDetail card={card} now={now} />
        </span>
      </span>
    </>
  );
  return (
    <li>
      {lead ? (
        <button
          type="button"
          aria-label={t('living.board.note', { title: card.task.title })}
          onClick={() => change((state) => withPerson(state, lead.id))}
          className="flex w-full cursor-pointer flex-col rounded-md border bg-card p-2 text-left text-xs shadow-sm hover:bg-accent"
        >
          {body}
        </button>
      ) : (
        <div className="flex flex-col rounded-md border bg-card p-2 text-xs shadow-sm">{body}</div>
      )}
    </li>
  );
}

/**
 * The floor's whiteboard, a Kanban board of its tasks by where they stand: waiting for a slot, worked on, waiting for
 * you, ready for your review, and repeating tasks between rounds. It reads from the floor's real work; the scene draws
 * the same, and a card peeks at its lead's conversation. It opens over the view it was called from, inside its bounds;
 * Escape or the close button put it away.
 */
export function FloorWhiteboard({ floor, onClose }: { floor: FloorView; onClose: () => void }) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const lanes = livingFloor.floorBoard(snapshot, floor.id);
  const counting = lanes.some((lane) => lane.column === 'next' && lane.cards.length > 0);
  const now = useNow(1000, counting);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <section
      role="dialog"
      aria-label={t('living.board.title')}
      aria-describedby="floor-whiteboard-hint"
      className="absolute inset-x-3 top-3 z-30 flex max-h-[60%] flex-col rounded-lg border bg-card/95 shadow-lg backdrop-blur sm:inset-x-4 sm:top-4"
    >
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <RefreshCw className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            {t('living.board.title')}
          </h2>
          <p id="floor-whiteboard-hint" className="truncate text-xs text-muted-foreground">
            {t('living.board.hint')}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('living.board.close')}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 overflow-auto p-3">
        {lanes.map((lane) => {
          const Icon = COLUMN_ICONS[lane.column];
          return (
            <section
              key={lane.column}
              aria-label={t('living.board.column', {
                name: t(columnKey(lane.column)),
                count: lane.cards.length,
              })}
              className="flex min-w-40 flex-1 flex-col rounded-md border bg-background"
            >
              <h3 className="flex items-center gap-1.5 border-b px-2 py-1.5 text-xs font-medium">
                <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex-1 truncate">{t(columnKey(lane.column))}</span>
                <span className="tabular-nums text-muted-foreground">{lane.cards.length}</span>
              </h3>
              {lane.cards.length === 0 ? (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                  {t('living.board.empty')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5 p-1.5">
                  {lane.cards.map((card) => (
                    <Card key={card.task.id} card={card} now={now} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
