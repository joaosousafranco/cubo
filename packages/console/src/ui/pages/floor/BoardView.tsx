import type { FloorView, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { EllipsisVertical, NotebookPen, Sofa, UserPlus, UserX } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { LivingFloor, type NextRound } from '../../../domain/models/LivingFloor';
import { type DepartmentGroup, OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { TaskTree } from '../../../domain/models/TaskTree';
import { WorkSigns } from '../../../domain/models/WorkSigns';
import { useOfficeView } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { Avatar } from '../../components/people/Avatar';
import { LeadBadge } from '../../components/people/LeadSeat';
import { PersonHover } from '../../components/people/PersonHover';
import { leavesIn } from '../../components/people/ReleaseCountdown';
import { moreText, stateText } from '../../components/people/StatusBadge';
import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { cn } from '../../components/primitives/utils';
import { RepeatStatus } from '../../components/repeat/RepeatBar';
import { DEPARTMENT_HEX } from './DepartmentPalette';
import { COLUMN_ICONS, columnKey } from './FloorWhiteboard';
import { QueueTray } from './QueueTray';
import { SignBadge, SignPill } from './WorkSignMark';

type BoardProps = {
  readonly floor: FloorView;
  readonly groups: readonly DepartmentGroup[];
  /** Whoever has no work: they wait in the lounge, not in their department. */
  readonly lounge?: readonly StaffMemberView[];
  readonly onPerson: (person: StaffMemberView, anchor: Element) => void;
  /** The clock or the whiteboard card was picked; the floor's whiteboard opens over the view. */
  readonly onOpenBoard: () => void;
  /** The person picked from the Needs-you rail, whose card is ringed and brought into view. */
  readonly highlight?: string | undefined;
};

/** The time now as the card reads it, "HH:MM" on a 24-hour face. */
function clockTime(now: number): string {
  const date = new Date(now);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A small clock dial whose hands read the time now, hour and minute, on a 24-hour face. */
function ClockDial({ now }: { now: number }) {
  const { t } = useTranslation();
  const date = new Date(now);
  const minute = date.getMinutes() * 6;
  const hour = ((date.getHours() % 12) + date.getMinutes() / 60) * 30;
  return (
    <svg
      viewBox="-12 -12 24 24"
      className="size-10 shrink-0"
      role="img"
      aria-label={t('living.timeNow', { time: clockTime(now) })}
    >
      <circle r={11} fill="var(--card)" stroke="var(--border)" strokeWidth={1.5} />
      {[0, 90, 180, 270].map((tick) => (
        <line
          key={tick}
          y1={-9}
          y2={-7.5}
          stroke="var(--muted-foreground)"
          transform={`rotate(${tick})`}
        />
      ))}
      <line
        y2={-5.5}
        stroke="var(--foreground)"
        strokeWidth={1.9}
        strokeLinecap="round"
        transform={`rotate(${hour})`}
      />
      <line
        y2={-8.5}
        stroke="var(--foreground)"
        strokeWidth={1.3}
        strokeLinecap="round"
        transform={`rotate(${minute})`}
      />
      <circle r={1.4} fill="var(--primary)" />
    </svg>
  );
}

const SUMMARY_CARD =
  'rounded-xl border bg-card p-4 text-left shadow-xs transition hover:border-primary/50 hover:shadow-sm';

/** The floor's clock card: it ticks by itself, so the board around it is not drawn again every second. */
function BoardClock({
  round,
  counting,
  onOpenBoard,
}: {
  round: NextRound | undefined;
  counting: boolean;
  onOpenBoard: () => void;
}) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  const now = useNow(counting ? 1000 : 30_000);
  const minutes = round ? livingFloor.minutesUntil(round.at, now) : undefined;
  const card = SUMMARY_CARD;
  return (
    <button
      type="button"
      aria-label={t('living.clockFace')}
      onClick={onOpenBoard}
      className={`flex items-center gap-3 ${card}`}
    >
      <ClockDial now={now} />
      <span className="min-w-0">
        <span className="block font-medium tabular-nums">{clockTime(now)}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {round
            ? minutes === 0
              ? t('living.roundDue')
              : t('living.roundIn', { count: minutes })
            : t('living.noRound')}
        </span>
      </span>
    </button>
  );
}

/** The floor's clock and whiteboard, as two cards above the board; picking either opens the floor's whiteboard. */
function BoardSummary({ floor, onOpenBoard }: { floor: FloorView; onOpenBoard: () => void }) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  const { lanes, round } = useOfficeView((snapshot) => ({
    lanes: livingFloor.floorBoard(snapshot, floor.id),
    round: livingFloor.nextRound(snapshot, floor.id),
  }));
  const counting = lanes.some((lane) => lane.column === 'next' && lane.cards.length > 0);
  const card = SUMMARY_CARD;
  // Side by side only where the board itself is wide enough, measured on its own width rather than the window's: with
  // the side pane open the column is narrow, and two cards there leave the whiteboard's counter words no room.
  return (
    <div className="@container">
      <div className="grid gap-4 @lg:grid-cols-2">
        <BoardClock round={round} counting={counting} onOpenBoard={onOpenBoard} />
        <button
          type="button"
          aria-label={t('living.board.open')}
          onClick={onOpenBoard}
          className={`flex flex-col gap-2 ${card}`}
        >
          <span className="flex items-center gap-2">
            <NotebookPen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="flex-1 font-medium">{t('living.board.title')}</span>
            <span className="hidden truncate text-xs text-muted-foreground @lg:inline">
              {t('living.board.hint')}
            </span>
          </span>
          {/* Each counter says its column in words, as the Office view's counters do; three to a row, so the words fit. */}
          <ul className="grid grid-cols-3 gap-1.5">
            {lanes.map((lane) => {
              const Icon = COLUMN_ICONS[lane.column];
              return (
                <li
                  key={lane.column}
                  className="flex min-w-0 flex-col items-center gap-1 rounded-md bg-muted/60 px-1 py-2"
                >
                  <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                  <span className="text-sm font-semibold tabular-nums">{lane.cards.length}</span>
                  <span
                    data-lane-label
                    className="text-center text-[11px] leading-tight break-words text-muted-foreground"
                  >
                    {t(columnKey(lane.column))}
                  </span>
                </li>
              );
            })}
          </ul>
        </button>
      </div>
    </div>
  );
}

function BoardPerson({
  person,
  onPerson,
  highlighted = false,
}: {
  person: StaffMemberView;
  onPerson: BoardProps['onPerson'];
  highlighted?: boolean;
}) {
  const card = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (highlighted) card.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [highlighted]);
  const workSigns = useInjection(WorkSigns);
  const selectors = useInjection(OfficeSelectors);
  const floorLeads = useInjection(FloorLeads);
  // Only this person's part of the office: their card draws again when it changes.
  const taskTree = useInjection(TaskTree);
  const { sign, task, leads, title, display, detail } = useOfficeView((snapshot) => {
    const task = selectors.currentTaskOf(snapshot, person.id);
    return {
      sign: workSigns.workSign(snapshot, person),
      task,
      leads: floorLeads.isLead(snapshot, person),
      title: selectors.agentTypeById(snapshot, person.agentTypeId)?.title,
      display: task && selectors.displayStateOf(snapshot, task),
      detail: task && taskTree.stateDetailOf(snapshot, task),
    };
  });
  const { t } = useTranslation();
  const more = display && moreText(t, display, detail);
  const leaves = leavesIn(selectors, person.releaseAt, t);
  return (
    <li>
      <PersonHover person={person}>
        <button
          ref={card}
          type="button"
          data-highlighted={highlighted || undefined}
          onClick={(event) => onPerson(person, event.currentTarget)}
          className={cn(
            'flex w-full cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 text-left shadow-xs transition hover:border-primary/50 hover:shadow-sm',
            highlighted && 'border-warning ring-2 ring-warning',
          )}
        >
          <span className="relative shrink-0">
            <Avatar look={person.look} name={person.name} size={40} />
            <SignBadge sign={sign} more={more} className="absolute -top-1.5 -right-1.5" />
          </span>
          <span className="min-w-0 flex-1">
            {/* A pill too long to sit beside the name goes below it, so the name reads in full. */}
            <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium">{person.name}</span>
                {leads && <LeadBadge />}
              </span>
              <SignPill sign={sign} />
            </span>
            <span className="block truncate text-xs text-muted-foreground">{title}</span>
            {task && <span className="mt-1 block truncate text-xs">{task.title}</span>}
            {display && more && (
              <span className="block truncate text-xs text-muted-foreground">
                {stateText(t, display, detail)}
              </span>
            )}
            {task && <RepeatStatus task={task} className="mt-0.5" />}
            {leaves && (
              <span className="mt-1 block truncate text-xs text-muted-foreground">
                {t('floor.withoutWork', { time: leaves })}
              </span>
            )}
          </span>
        </button>
      </PersonHover>
    </li>
  );
}

/** The floor as a board: a column per department, a card per person at work, and the lounge for whoever has none. */
export function BoardView({
  floor,
  groups,
  lounge = [],
  onPerson,
  onOpenBoard,
  highlight,
}: BoardProps) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  const away = new Set(lounge.map((person) => person.id));
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <QueueTray floorId={floor.id} inline />
      <BoardSummary floor={floor} onOpenBoard={onOpenBoard} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
        {groups.map(({ department, staff: everyone }) => {
          const staff = everyone.filter((person) => !away.has(person.id));
          return (
            <section
              key={department.id}
              aria-label={department.name}
              className="flex flex-col gap-3 rounded-xl bg-muted/60 p-3"
            >
              <header className="flex items-center gap-2">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: DEPARTMENT_HEX[department.color] }}
                  aria-hidden
                />
                <h3 className="flex-1 truncate text-sm font-semibold">{department.name}</h3>
                {!department.director && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${t('floor.hire')}: ${department.name}`}
                    onClick={() =>
                      openDialog({ kind: 'hire', floorId: floor.id, departmentId: department.id })
                    }
                  >
                    <UserPlus />
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t('floor.departmentMenu')}: ${department.name}`}
                    >
                      <EllipsisVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() =>
                        openDialog({
                          kind: 'department',
                          floorId: floor.id,
                          departmentId: department.id,
                        })
                      }
                    >
                      {t('floor.editDepartment')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() =>
                        openDialog({
                          kind: 'removeDepartment',
                          floorId: floor.id,
                          departmentId: department.id,
                        })
                      }
                    >
                      {t('floor.removeDepartment')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </header>
              {staff.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">{t('floor.emptyDepartment')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {staff.map((person) => (
                    <BoardPerson
                      key={person.id}
                      person={person}
                      onPerson={onPerson}
                      highlighted={person.id === highlight}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {groups.length > 0 && (
          <section
            aria-label={t('floor.lounge')}
            className="flex flex-col gap-3 rounded-xl border border-dashed bg-muted/30 p-3"
          >
            <header className="flex items-center gap-2">
              <Sofa className="size-4 text-muted-foreground" aria-hidden />
              <h3 className="flex-1 truncate text-sm font-semibold">{t('floor.lounge')}</h3>
              {lounge.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={t('floor.fireLounge')}
                  title={t('floor.fireLounge')}
                  onClick={() => openDialog({ kind: 'fireLounge', floorId: floor.id })}
                >
                  <UserX />
                </Button>
              )}
            </header>
            {lounge.length === 0 ? (
              <p className="px-1 text-sm text-muted-foreground">{t('floor.loungeEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {lounge.map((person) => (
                  <BoardPerson
                    key={person.id}
                    person={person}
                    onPerson={onPerson}
                    highlighted={person.id === highlight}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
