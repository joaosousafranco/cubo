import type { TFunction } from 'i18next';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Crown,
  type LucideIcon,
  Maximize,
  Minus,
  PanelRightOpen,
  Plus,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FloorView, StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { isLead } from '../../../domain/models/Lead';
import {
  countdownLabel,
  floorBoard,
  type Handoff,
  type Huddle,
  minutesUntil,
  nextRound,
} from '../../../domain/models/LivingFloor';
import { nameCard } from '../../../domain/models/NameCard';
import { type PersonBubble, personBubble } from '../../../domain/models/PersonBubble';
import {
  agentTypeById,
  currentTaskOf,
  type DepartmentGroup,
  floorActivity,
  personStatus,
} from '../../../domain/models/Selectors';
import { SIGN_STATES, signStateOf, workSign } from '../../../domain/models/WorkSign';
import { useSnapshot } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { Avatar } from '../../components/people/Avatar';
import { leavesIn } from '../../components/people/ReleaseCountdown';
import { Button } from '../../components/primitives/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/primitives/popover';
import { cn } from '../../components/primitives/utils';
import { DEPARTMENT_HEX } from './DepartmentPalette';
import { useVisitors, VisitorsList } from './EntranceVisitors';
import { COLUMN_ICONS } from './FloorWhiteboard';
import { CENTER, type FutureLayout, type Point, VIEW } from './FutureLayout';
import { lineOf } from './FutureMap';
import { MAX_K, type MapView, MIN_K, type Size, visibleBox } from './FutureMotion';
import { useFling } from './useHolo';
import { SIGN_HUE, SIGN_ICON } from './WorkSignMark';

/** A control on the deck: a ghost button in the deck's own colours. */
const DECK_BUTTON = 'fx-deck-button';

/** Lights the glass where the pointer is, like a reflection that follows it. */
export function sheen(event: React.PointerEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--sx', `${Math.round(event.clientX - rect.left)}px`);
  event.currentTarget.style.setProperty('--sy', `${Math.round(event.clientY - rect.top)}px`);
}

/**
 * A pane of frosted glass floating in front of the base, tilted toward it: grab it by its title bar to drag it anywhere
 * and fling it, fold it away, or move it from the keyboard. Its glass catches the light where the pointer is.
 */
export function HoloPanel({
  title,
  icon: Icon,
  delay,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  /** When it slides in on the way in, in seconds. */
  delay: number;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const panel = useRef<HTMLElement>(null);
  const { offset, held, handle } = useFling(panel);
  const [folded, setFolded] = useState(false);
  const body = useId();
  return (
    <section
      ref={panel}
      aria-label={title}
      data-held={held ? '' : undefined}
      onPointerMove={sheen}
      className={cn('fx-panel absolute z-10', className)}
      style={{ translate: `${offset.x}px ${offset.y}px`, animationDelay: `${delay}s` }}
    >
      <div className="fx-panel-frame">
        <header className="flex items-center gap-1 border-b fx-hairline py-1 pr-1 pl-3">
          <button
            type="button"
            aria-label={t('future.move', { panel: title })}
            title={t('future.move', { panel: title })}
            className="fx-handle flex min-w-0 flex-1 cursor-grab touch-none items-center gap-2 py-1 text-left outline-none active:cursor-grabbing"
            {...handle}
          >
            <Icon className="size-3.5 shrink-0 fx-accent" aria-hidden />
            <span className="truncate font-mono text-[11px] font-semibold tracking-[0.22em] fx-ink uppercase">
              {title}
            </span>
            <span aria-hidden className="fx-grip ml-auto" />
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={!folded}
            aria-controls={body}
            aria-label={t(folded ? 'future.unfold' : 'future.fold', { panel: title })}
            className={DECK_BUTTON}
            onClick={() => setFolded(!folded)}
          >
            {folded ? <ChevronDown /> : <ChevronUp />}
          </Button>
        </header>
        <div id={body} hidden={folded} className="p-3">
          {children}
        </div>
      </div>
    </section>
  );
}

/** The deck's clock: the office's time, to the second. */
function Clock() {
  const { t } = useTranslation();
  const now = new Date(useNow(1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    <div className="fx-readout">
      <dt>{t('future.clock')}</dt>
      <dd className="tabular-nums">{`${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`}</dd>
    </div>
  );
}

/** The next round as one more readout, counting down to the second; only while a repeating task is between rounds. */
function Round({ floorId }: { floorId: string }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const round = nextRound(snapshot, floorId);
  const now = useNow(1000, round !== undefined);
  if (!round) return null;
  return (
    <div className="fx-readout" data-readout="round">
      <dt>{t('future.round')}</dt>
      <dd className="tabular-nums">{countdownLabel(Date.parse(round.at) - now)}</dd>
    </div>
  );
}

/**
 * The visitors at the floor's door, as one more readout: only while someone is there, and pressing it opens who they are
 * and lets one move in.
 */
function Visitors({ floorId }: { floorId: string }) {
  const { t } = useTranslation();
  const { visitors, looking, lookAgain } = useVisitors(floorId);
  if (visitors.length === 0) return null;
  return (
    <div className="fx-readout pointer-events-auto" data-readout="visitors">
      <dt>{t('visitors.button')}</dt>
      <dd>
        <Popover>
          <PopoverTrigger
            aria-label={t('future.visitors', { count: visitors.length })}
            className="fx-readout-button tabular-nums"
          >
            {String(visitors.length).padStart(2, '0')}
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="flex w-96 flex-col gap-3 p-4">
            <VisitorsList visitors={visitors} looking={looking} onLookAgain={lookAgain} />
          </PopoverContent>
        </Popover>
      </dd>
    </div>
  );
}

/** The strip along the top: the floor's name and what the map shows, and the floor's numbers like a resource bar. */
export function Hud({
  floor,
  people,
  hot,
}: {
  floor: FloorView;
  people: number;
  /** The department pointed at on the map, read out beside the floor's name. */
  hot: DepartmentGroup | undefined;
}) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const activity = floorActivity(snapshot, floor.id);
  const statuses = hot?.staff.map((person) => personStatus(snapshot, person.id)) ?? [];
  const working = statuses.filter((status) => status === 'working').length;
  const waiting = statuses.filter((status) => status === 'waiting').length;
  const focus = hot && [
    hot.department.name,
    t('future.people', { count: hot.staff.length }),
    ...(working > 0 ? [t('floor.counts.working', { count: working })] : []),
    ...(waiting > 0 ? [t('floor.counts.waiting', { count: waiting })] : []),
  ];
  const readouts = [
    { key: 'people', label: t('future.everyone'), value: people, hue: 'var(--fx-ink)' },
    { key: 'working', label: t('status.working'), value: activity.working, hue: SIGN_HUE.work },
    { key: 'waiting', label: t('status.waiting'), value: activity.waiting, hue: SIGN_HUE.hand },
    { key: 'queued', label: t('status.queued'), value: activity.queued, hue: SIGN_HUE.quiet },
    { key: 'lounge', label: t('floor.lounge'), value: activity.idle, hue: SIGN_HUE.free },
  ];
  return (
    <div className="fx-hud pointer-events-none absolute inset-x-4 top-3 z-10 flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="fx-chip">
          <span aria-hidden className="fx-chip-dot" />
          {floor.name}
        </span>
        {focus && (
          <span key={hot.department.id} data-focus className="fx-focus truncate">
            {focus.join(' · ')}
          </span>
        )}
      </div>
      <dl aria-label={t('floor.counts.label')} className="flex shrink-0 items-stretch gap-1">
        {readouts.map(({ key, label, value, hue }) => (
          <div key={key} className="fx-readout" data-readout={key} data-live={value > 0 ? '' : undefined}>
            <dt>{label}</dt>
            <dd style={{ color: hue }} className="tabular-nums">
              {String(value).padStart(2, '0')}
            </dd>
          </div>
        ))}
        <Visitors floorId={floor.id} />
        <Round floorId={floor.id} />
        <Clock />
      </dl>
    </div>
  );
}

/** The floor's whiteboard on the deck: its columns and counts on frosted glass; pressing it opens the full board. */
export function Whiteboard({ floor, onOpenBoard }: { floor: FloorView; onOpenBoard: () => void }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const lanes = floorBoard(snapshot, floor.id);
  return (
    <HoloPanel title={t('living.board.title')} icon={RefreshCw} delay={1.4} className="fx-from-left top-16 left-4 w-56">
      <button
        type="button"
        aria-label={t('living.board.open')}
        onClick={onOpenBoard}
        className="flex w-full cursor-pointer flex-col gap-2 rounded-lg p-1 text-left outline-none transition hover:opacity-80 focus-visible:opacity-80"
      >
        <ul className="flex gap-1.5">
          {lanes.map((lane) => {
            const Icon = COLUMN_ICONS[lane.column];
            return (
              <li key={lane.column} className="flex flex-1 flex-col items-center gap-1">
                <Icon className="size-3.5 fx-accent" aria-hidden />
                <span className="font-mono text-sm font-semibold tabular-nums fx-ink">
                  {String(lane.cards.length).padStart(2, '0')}
                </span>
                <span className="sr-only">{t(`living.board.col.${lane.column}`)}</span>
              </li>
            );
          })}
        </ul>
        <span className="text-[11px] fx-ink-faint">{t('living.board.hint')}</span>
      </button>
    </HoloPanel>
  );
}

/** What each sign on a person means: its colour, its sign and its words, never the colour alone. */
function Legend() {
  const { t } = useTranslation();
  return (
    <ul aria-label={t('future.legend')} className="fx-legend">
      {SIGN_STATES.map((state) => {
        const Sign = SIGN_ICON[state];
        return (
          <li key={state} data-legend={state} style={{ color: SIGN_HUE[state] }}>
            <Sign aria-hidden className="size-3" />
            <span>{t(`future.state.${state}`)}</span>
          </li>
        );
      })}
    </ul>
  );
}

type PersonHandlers = {
  readonly onPerson: (person: StaffMemberView, anchor: Element) => void;
  readonly onFocusPerson: (person: StaffMemberView) => void;
};

/** A row for someone who needs the user or has failed: a pulsing dot, their name and their task. */
function AlertRow({ person, onPerson, onFocusPerson }: { person: StaffMemberView } & PersonHandlers) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const card = nameCard(snapshot, person);
  const state = signStateOf(card);
  return (
    <li>
      <button
        type="button"
        data-alert={state}
        className="fx-row"
        style={{ color: SIGN_HUE[state] }}
        onClick={(event) => onPerson(person, event.currentTarget)}
        onPointerEnter={() => onFocusPerson(person)}
        onFocus={() => onFocusPerson(person)}
      >
        <span aria-hidden className="fx-alert-dot" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-sm font-semibold fx-ink">{person.name}</span>
            <span
              className="shrink-0 font-mono text-[10px] tracking-wider uppercase"
              style={{ color: SIGN_HUE[state] }}
            >
              {t(`future.state.${state}`)}
            </span>
          </span>
          <span className="block truncate font-mono text-[11px] fx-ink-soft">{lineOf(card)}</span>
        </span>
      </button>
    </li>
  );
}

/** What needs the user first (who waits for them, who failed), then the links between people: hand-offs and huddles. */
export function Priority({
  alerts,
  handoffs,
  huddles,
  onPerson,
  onFocusPerson,
}: {
  alerts: readonly StaffMemberView[];
  handoffs: readonly Handoff[];
  huddles: readonly Huddle[];
} & PersonHandlers) {
  const { t } = useTranslation();
  return (
    <div className="flex max-h-[min(12rem,28vh)] flex-col gap-3 overflow-y-auto pr-1">
      {alerts.length === 0 ? (
        <p className="font-mono text-[11px] fx-ok">{t('future.allClear')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {alerts.map((person) => (
            <AlertRow key={person.id} person={person} onPerson={onPerson} onFocusPerson={onFocusPerson} />
          ))}
        </ul>
      )}
      <div>
        <h3 className="mb-1.5 font-mono text-[10px] font-semibold tracking-[0.22em] fx-accent uppercase">
          {t('future.together')}
        </h3>
        {handoffs.length + huddles.length === 0 ? (
          <p className="font-mono text-[11px] fx-ink-faint">{t('future.nobodyTogether')}</p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-xs fx-ink">
            {handoffs.map((handoff) => (
              <li key={`${handoff.from.id}>${handoff.to.id}`} data-link="handoff" className="fx-link-row">
                {t('living.handoff', { from: handoff.from.name, to: handoff.to.name, title: handoff.title })}
              </li>
            ))}
            {huddles.map((huddle) => (
              <li key={huddle.task.id} data-link="huddle" className="fx-link-row">
                {t('living.huddle', {
                  people: huddle.people.map((person) => person.name).join(', '),
                  title: huddle.task.title,
                })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The whole base from straight above, small: a block per pad, a dot per person, the part the map shows boxed. */
export function Minimap({
  layout,
  view,
  size,
  onCenter,
}: {
  layout: FutureLayout;
  view: MapView;
  size: Size;
  onCenter: (at: Point) => void;
}) {
  const snapshot = useSnapshot();
  const seen = visibleBox(view, size);
  const pick = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    onCenter({
      x: ((event.clientX - rect.left) / rect.width) * VIEW.width,
      y: ((event.clientY - rect.top) / rect.height) * VIEW.height,
    });
  };
  const { scale } = layout;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      preserveAspectRatio="none"
      className="fx-minimap h-full w-full cursor-crosshair"
      onClick={pick}
    >
      <g transform={`translate(${CENTER.x * (1 - scale)} ${CENTER.y * (1 - scale)}) scale(${scale})`}>
        {layout.zones.map((zone) => {
          const color = zone.kind === 'department' ? DEPARTMENT_HEX[zone.department.color] : 'var(--fx-lounge)';
          return (
            <rect
              key={zone.kind === 'department' ? zone.department.id : 'lounge'}
              data-block={zone.kind}
              x={zone.box.x}
              y={zone.box.y}
              width={zone.box.width}
              height={zone.box.height}
              rx={24}
              fill={color}
              fillOpacity={0.28}
              stroke={color}
              strokeWidth={8}
            />
          );
        })}
        {layout.zones
          .flatMap((zone) => zone.units)
          .map(({ person, at }) => (
            <circle
              key={person.id}
              cx={at.x}
              cy={at.y}
              r={22}
              fill={SIGN_HUE[signStateOf(nameCard(snapshot, person))]}
            />
          ))}
      </g>
      <rect
        data-viewport
        x={seen.x}
        y={seen.y}
        width={seen.width}
        height={seen.height}
        fill="var(--fx-line)"
        fillOpacity={0.06}
        stroke="var(--fx-ink)"
        strokeWidth={10}
      />
    </svg>
  );
}

/** What a person's bubble says, in the user's language; a round counts down in minutes from `now`. */
export function bubbleWords(bubble: PersonBubble, t: TFunction, now: number): string {
  switch (bubble.says) {
    case 'step':
      return bubble.step;
    case 'operation':
      return bubble.operation;
    case 'nextRound':
      return t('bubble.nextRound', { time: `${minutesUntil(bubble.at, now)} min` });
    case 'waitingFor':
      return t('bubble.waitingFor', { who: bubble.who });
    case 'approve':
      return t('bubble.approve', { title: bubble.title });
    default:
      return t(`bubble.${bubble.says}`);
  }
}

/** The selected person, read out in full like a game's unit panel: portrait, role, status, pose, task, step and plan. */
export function UnitReadout({ person }: { person: StaffMemberView | undefined }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const now = useNow(30_000);
  if (!person) return <p className="px-2 font-mono text-[11px] fx-ink-faint">{t('future.personHint')}</p>;
  const card = nameCard(snapshot, person);
  const sign = workSign(snapshot, person);
  const { state, pose } = sign;
  const hue = SIGN_HUE[state];
  const Sign = SIGN_ICON[sign.kind];
  const bubble = personBubble(snapshot, person, now);
  const task = currentTaskOf(snapshot, person.id);
  const plan = task?.plan ?? [];
  const done = plan.filter((item) => item.status === 'completed').length;
  const leaves = leavesIn(person.releaseAt, t);
  return (
    <div data-readout-person={person.id} className="flex min-w-0 flex-1 gap-3">
      <div className="fx-big-portrait" style={{ color: hue }}>
        <Avatar look={person.look} name={person.name} size={64} className="bg-transparent" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex items-center gap-1.5 truncate text-base leading-tight font-semibold fx-ink">
          {person.name}
          {isLead(snapshot, person) && <Crown className="size-3.5 shrink-0 fx-gold" aria-label={t('lead.badge')} />}
          <span className="truncate font-mono text-[11px] font-normal fx-ink-faint">
            {agentTypeById(snapshot, person.agentTypeId)?.title}
          </span>
        </p>
        <p className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider uppercase" style={{ color: hue }}>
          <Sign aria-hidden className="size-3.5" />
          {t(`future.state.${state}`)}
          {pose && (
            <>
              <span aria-hidden>·</span>
              {t(`living.pose.${pose}`)}
            </>
          )}
        </p>
        {card &&
          ('title' in card ? (
            <p className="truncate font-mono text-xs" style={{ color: hue }}>
              {card.title}
            </p>
          ) : (
            <p className="truncate text-xs fx-ink-faint">{card.reportsTo}</p>
          ))}
        {bubble && <p className="fx-says truncate">{bubbleWords(bubble, t, now)}</p>}
        {plan.length > 0 && (
          <div className="flex items-center gap-2" title={t('future.plan', { done, total: plan.length })}>
            <div aria-hidden className="flex flex-1 gap-0.5">
              {plan.map((item, index) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: plan steps have no ids and keep their order
                  key={index}
                  data-step={item.status}
                  className={cn(
                    'h-1.5 flex-1 rounded-full',
                    item.status === 'completed'
                      ? 'fx-step-done'
                      : item.status === 'in_progress'
                        ? 'fx-step-live fx-step-doing'
                        : 'fx-step-todo',
                  )}
                />
              ))}
            </div>
            <span className="font-mono text-[10px] fx-ink-faint tabular-nums">
              {done}/{plan.length}
            </span>
          </div>
        )}
        {leaves && (
          <p className="truncate font-mono text-[11px] fx-ink-faint">{t('floor.withoutWork', { time: leaves })}</p>
        )}
      </div>
    </div>
  );
}

/**
 * The console along the bottom, like a game's command bar: the base's minimap, the person pointed at read out in full,
 * and what can be done with them: follow them in the side pane, find them on the base, or hire into their department.
 */
export function Console({
  person,
  layout,
  view,
  size,
  onCenter,
  onZoom,
  onHome,
  onPerson,
  onFind,
  onHire,
}: {
  person: StaffMemberView | undefined;
  layout: FutureLayout;
  view: MapView;
  size: Size;
  onCenter: (at: Point) => void;
  onZoom: (factor: number) => void;
  onHome: () => void;
  onPerson: (person: StaffMemberView, anchor: Element) => void;
  onFind: (person: StaffMemberView) => void;
  onHire: (departmentId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-label={t('future.console')} className="fx-console">
      <Legend />
      <div className="fx-console-map">
        <Minimap layout={layout} view={view} size={size} onCenter={onCenter} />
        <div className="fx-zoom">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('floor.zoomOut')}
            className={DECK_BUTTON}
            disabled={view.k <= MIN_K}
            onClick={() => onZoom(0.8)}
          >
            <Minus />
          </Button>
          <span className="font-mono text-[10px] fx-ink-soft tabular-nums" aria-live="polite">
            {Math.round(view.k * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('floor.zoomIn')}
            className={DECK_BUTTON}
            disabled={view.k >= MAX_K}
            onClick={() => onZoom(1.25)}
          >
            <Plus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('floor.fit')}
            title={t('floor.fit')}
            className={DECK_BUTTON}
            onClick={onHome}
          >
            <Maximize />
          </Button>
        </div>
      </div>
      <UnitReadout person={person} />
      {person && (
        <div className="fx-commands">
          <Button variant="ghost" className="fx-command" onClick={(event) => onPerson(person, event.currentTarget)}>
            <PanelRightOpen aria-hidden />
            {t('card.openInPane')}
          </Button>
          <Button variant="ghost" className="fx-command" onClick={() => onFind(person)}>
            <Crosshair aria-hidden />
            {t('future.find')}
          </Button>
          <Button variant="ghost" className="fx-command" onClick={() => onHire(person.departmentId)}>
            <UserPlus aria-hidden />
            {t('floor.hire')}
          </Button>
        </div>
      )}
    </section>
  );
}
