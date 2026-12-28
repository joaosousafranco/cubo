import type {
  AppView,
  FloorView,
  OfficeSnapshot,
  StaffMemberView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { FillTone } from '@cubo/contract/kernel/Compaction';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { type KeyboardEvent, useEffect, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps, type WallStatus } from '../../../domain/models/Apps';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { type BoardLane, LivingFloor, type NextRound } from '../../../domain/models/LivingFloor';
import { NameCards } from '../../../domain/models/NameCards';
import {
  type BoardColumn,
  type CardState,
  OfficeSelectors,
  type PersonState,
} from '../../../domain/models/OfficeSelectors';
import type { BubbleTone, PersonBubble } from '../../../domain/models/PersonBubble';
import { PersonBubbles } from '../../../domain/models/PersonBubbles';
import { PersonContexts } from '../../../domain/models/PersonContexts';
import { TaskTree } from '../../../domain/models/TaskTree';
import { WorkSigns } from '../../../domain/models/WorkSigns';
import { useOfficeView } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { oneLine } from '../../components/drawer/cutText';
import { Avatar } from '../../components/people/Avatar';
import { PersonHover } from '../../components/people/PersonHover';
import { detailText, moreText } from '../../components/people/StatusBadge';
import { type BubbleBox, CARD_SHIFTS, insideOf, moved, placeAll } from './BubblePlacement';
import { DEPARTMENT_HEX } from './DepartmentPalette';
import { COLUMN_ICONS } from './FloorWhiteboard';
import {
  CORRIDOR,
  cardPointOf,
  DESK_SIZE,
  type Desk,
  type OfficeLayout,
  type Plate,
  type Point,
  project,
  type Room,
  seatOf,
  WALL_HEIGHT,
} from './OfficeLayout';
import { type WallGeom, type WallScreenBox, wallGeom } from './WallLayout';
import { SignBadgeSvg } from './WorkSignMark';

type SceneProps = {
  readonly floor: FloorView;
  readonly layout: OfficeLayout;
  readonly zoom: number;
  /** A person was picked; the card opens beside the element that was clicked. */
  readonly onPerson: (person: StaffMemberView, anchor: Element) => void;
  readonly onHire: (departmentId: string) => void;
  /** The wall clock or the wall board was picked; the floor's whiteboard opens over the view. */
  readonly onOpenBoard: () => void;
  /** An app's screen on the wall was picked; the app's screen opens. */
  readonly onOpenApp: (appId: string) => void;
  /** The person picked from the Needs-you rail, ringed at their desk so the eye finds them. */
  readonly highlight?: string | undefined;
};

const points = (...corners: { x: number; y: number }[]) =>
  corners.map(({ x, y }) => `${x},${y}`).join(' ');

function activate(action: (target: Element) => void) {
  return (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action(event.currentTarget);
    }
  };
}

/** How high one tile unit stands on screen. */
const Z = 36;

const lift = (point: Point, z: number): Point => ({ x: point.x, y: point.y - z * Z });

/** The slope of the floor's edges on screen, for drawing flat things on the back walls. */
const SLOPE = 26.565;
/** How wide a window pane is on a back wall, in pixels along it. */
const PANE = 52;

/** A pane's skyline: a few buildings of set heights, lit windows here and there at night. */
function Skyline({ width, height, seed }: { width: number; height: number; seed: number }) {
  const towers = [0.55, 0.8, 0.4, 0.95, 0.62, 0.48, 0.74];
  const parts = 3;
  return (
    <g>
      {Array.from({ length: parts }, (_, index) => {
        const tall = towers[(seed + index * 3) % towers.length]! * height * 0.7;
        const x = (index * width) / parts + 1;
        const w = width / parts - 2;
        return (
          <g key={x}>
            <rect x={x} y={-tall} width={w} height={tall} fill="var(--scene-skyline)" />
            {[0.3, 0.55].map((at) => (
              <rect
                key={at}
                x={x + w * at}
                y={-tall + 5 + ((seed + index) % 3) * 4}
                width={2}
                height={2}
                fill="var(--scene-city-light)"
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/**
 * A back wall with a row of windows, along the floor's edge from `from` for `length` pixels; `left` runs toward the
 * viewer's left. A `reserve` span (in wall pixels from the corner) stays plain wall, so the clock and board hang on it
 * without a window behind them.
 */
function WindowWall({
  from,
  length,
  left,
  reserve,
}: {
  from: Point;
  length: number;
  left: boolean;
  reserve?: readonly [number, number];
}) {
  const panes = Math.max(1, Math.floor((length - 12) / PANE));
  const gap = (length - panes * PANE) / 2;
  const sill = 16;
  const head = WALL_HEIGHT - 14;
  return (
    <g
      transform={`translate(${from.x} ${from.y}) skewY(${left ? -SLOPE : SLOPE})${left ? ' scale(-1 1)' : ''}`}
    >
      <rect
        x={0}
        y={-WALL_HEIGHT}
        width={length}
        height={WALL_HEIGHT}
        fill={left ? 'var(--scene-wall)' : 'var(--scene-wall-side)'}
      />
      {Array.from({ length: panes }, (_, index) => {
        const x = gap + index * PANE + 3;
        const w = PANE - 6;
        if (reserve && x < reserve[1] && x + w > reserve[0]) return null;
        return (
          <g key={x} data-window>
            <rect x={x} y={-head} width={w} height={head - sill} fill="url(#scene-sky)" />
            <g transform={`translate(${x} ${-sill}) scale(${left ? -1 : 1} 1)`}>
              <g transform={left ? `translate(${-w} 0)` : undefined}>
                <Skyline width={w} height={head - sill} seed={index + (left ? 2 : 0)} />
              </g>
            </g>
            <rect
              x={x}
              y={-head}
              width={w}
              height={head - sill}
              fill="none"
              stroke="var(--scene-frame)"
              strokeWidth={2}
            />
            <line
              x1={x + w / 2}
              y1={-head}
              x2={x + w / 2}
              y2={-sill}
              stroke="var(--scene-frame)"
              strokeWidth={1.5}
            />
          </g>
        );
      })}
      <rect x={0} y={-4} width={length} height={4} fill="var(--scene-frame)" opacity={0.35} />
      <rect
        x={0}
        y={-WALL_HEIGHT}
        width={length}
        height={3}
        fill="var(--scene-frame)"
        opacity={0.5}
      />
    </g>
  );
}

/** How far a wall runs on screen, undoing its slope, so a thing hung on it keeps its true width. */
function wallRun(from: Point, to: Point): number {
  return Math.hypot(to.x - from.x, to.y - from.y) * Math.cos((SLOPE * Math.PI) / 180);
}

/** A wall clock drawn flat on the back wall: its hands read the time now, the next round counting down beneath. */
function WallClock({ round, counting }: { round: NextRound | undefined; counting: boolean }) {
  const livingFloor = useInjection(LivingFloor);
  // Ticks every second while a repeating task counts down to its next round; the hands only need a fresh look otherwise.
  const now = useNow(counting ? 1000 : 30_000);
  const date = new Date(now);
  const minute = date.getMinutes() * 6;
  const hour = ((date.getHours() % 12) + date.getMinutes() / 60) * 30;
  return (
    <g>
      <circle r={22} fill="var(--card)" stroke="var(--border)" strokeWidth={2} />
      {[0, 90, 180, 270].map((tick) => (
        <line
          key={tick}
          y1={-18}
          y2={-15}
          stroke="var(--muted-foreground)"
          strokeWidth={1.3}
          transform={`rotate(${tick})`}
        />
      ))}
      <line
        y2={-11}
        stroke="var(--foreground)"
        strokeWidth={2.6}
        strokeLinecap="round"
        transform={`rotate(${hour})`}
      />
      <line
        y2={-16}
        stroke="var(--foreground)"
        strokeWidth={1.8}
        strokeLinecap="round"
        transform={`rotate(${minute})`}
      />
      <circle r={2.4} fill="var(--primary)" />
      {round && (
        <text
          y={39}
          textAnchor="middle"
          fontSize={12}
          fill="var(--muted-foreground)"
          className="tabular-nums"
        >
          {livingFloor.countdownLabel(Date.parse(round.at) - now)}
        </text>
      )}
    </g>
  );
}

/** A note's tint on the wall board, warm for work that wants a hand, soft otherwise, so a glance reads where the work is. */
const NOTE_TINT: Readonly<Record<BoardColumn, string>> = {
  queued: 'var(--muted-foreground)',
  working: 'var(--primary)',
  needsYou: 'var(--warning)',
  failed: 'var(--destructive)',
  readyForReview: 'var(--success)',
  next: 'var(--primary)',
};

/** The whiteboard drawn on the wall: a column per lane with its glyph and count, and a note or two for its first cards. */
function WallBoard({ lanes, width }: { lanes: readonly BoardLane[]; width: number }) {
  const pad = 8;
  const head = 22;
  const height = 80;
  const colW = (width - pad * 2) / lanes.length;
  return (
    <g>
      <rect
        width={width}
        height={height}
        rx={6}
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth={2}
      />
      <path
        d={`M6 0 H${width - 6} A6 6 0 0 1 ${width} 6 V${head} H0 V6 A6 6 0 0 1 6 0 Z`}
        fill="var(--muted)"
      />
      {lanes.map((lane, index) => {
        const Icon = COLUMN_ICONS[lane.column];
        const left = pad + index * colW;
        const notes = lane.cards.slice(0, 2);
        return (
          <g key={lane.column} transform={`translate(${left} 0)`}>
            {index > 0 && (
              <line
                x1={0}
                y1={head + 3}
                x2={0}
                y2={height - 5}
                stroke="var(--border)"
                strokeWidth={0.75}
              />
            )}
            <g
              transform={`translate(${colW / 2 - 11} 6)`}
              style={{ color: 'var(--muted-foreground)' }}
            >
              <Icon width={11} height={11} />
            </g>
            <text
              x={colW / 2 + 7}
              y={16}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              fill="var(--foreground)"
              className="tabular-nums"
            >
              {lane.cards.length}
            </text>
            {notes.map((card, slot) => (
              <rect
                key={card.task.id}
                x={3}
                y={head + 7 + slot * 18}
                width={colW - 6}
                height={14}
                rx={2.5}
                fill={NOTE_TINT[lane.column]}
                fillOpacity={0.22}
                stroke={NOTE_TINT[lane.column]}
                strokeOpacity={0.5}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** A status's colour on a wall screen: green when fine, amber while a command runs, red when the last run failed. */
const STATUS_TINT: Readonly<Record<WallStatus, string>> = {
  ok: 'var(--success)',
  running: 'var(--warning)',
  failed: 'var(--destructive)',
  idle: 'var(--muted-foreground)',
};

/** A text cut to the characters that fit a width at a font size, ending in an ellipsis when cut. */
function fitText(text: string, width: number, fontSize: number): string {
  const most = Math.max(1, Math.floor(width / (fontSize * 0.6)));
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
}

/**
 * The apps the floor hung on its wall, each a small framed screen: its title on a coloured bar, the first line of its state
 * and a dot for its status. Picking one opens the app's screen.
 */
function WallScreens({
  apps,
  boxes,
  onOpen,
  t,
}: {
  apps: readonly AppView[];
  boxes: readonly WallScreenBox[];
  onOpen: (appId: string) => void;
  t: TFunction;
}) {
  const floorApps = useInjection(Apps);
  return apps.map((app, index) => {
    const box = boxes[index]!;
    const status = floorApps.wallStatus(app);
    const line = app.stateMark?.line || t('apps.noState');
    const open = () => onOpen(app.id);
    const bar = 18;
    return (
      // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent.
      <g
        key={app.id}
        data-wall-screen={app.id}
        role="button"
        tabIndex={0}
        aria-label={t('apps.wallScreen', {
          title: app.title,
          status: t(`apps.wallStatus.${status}`),
        })}
        onClick={open}
        onKeyDown={activate(open)}
        transform={`translate(${box.x} ${box.y})`}
        className="cursor-pointer outline-none [&:focus-visible_.focus-ring]:opacity-100 [&:hover_.focus-ring]:opacity-100"
      >
        <title>{`${app.title} · ${line}`}</title>
        <rect
          width={box.width}
          height={box.height}
          rx={4}
          fill="var(--card)"
          stroke="var(--border)"
          strokeWidth={2}
        />
        <path
          d={`M4 0 H${box.width - 4} A4 4 0 0 1 ${box.width} 4 V${bar} H0 V4 A4 4 0 0 1 4 0 Z`}
          fill="var(--primary)"
        />
        <text x={6} y={13} fontSize={10} fontWeight={700} fill="var(--primary-foreground)">
          {fitText(app.title, box.width - 12, 10)}
        </text>
        <text x={6} y={33} fontSize={10} fill="var(--foreground)">
          {fitText(line, box.width - 12, 10)}
        </text>
        {[0.8, 0.55].map((share, row) => (
          <rect
            key={share}
            x={6}
            y={42 + row * 8}
            width={(box.width - 12) * share}
            height={3}
            rx={1.5}
            fill="var(--muted-foreground)"
            opacity={0.3}
          />
        ))}
        <circle
          data-status={status}
          cx={box.width - 8}
          cy={box.height - 8}
          r={3.5}
          fill={STATUS_TINT[status]}
        />
        <rect
          className="focus-ring opacity-0"
          x={-3}
          y={-3}
          width={box.width + 6}
          height={box.height + 6}
          rx={6}
          fill="none"
          stroke="var(--ring)"
          strokeWidth={3}
        />
      </g>
    );
  });
}

/**
 * The app screens, the clock and the whiteboard hung flat on the floor's right-hand back wall, on the window-free span
 * reserved for them; picking the clock or the whiteboard opens the floor's whiteboard over the view, and a screen its
 * app. Drawn behind the people, so bubbles never sit under it.
 */
function WallFixtures({
  corner,
  geom,
  counting,
  round,
  lanes,
  screens,
  onOpen,
  onOpenApp,
  t,
}: {
  corner: Point;
  geom: WallGeom;
  counting: boolean;
  round: NextRound | undefined;
  lanes: readonly BoardLane[];
  screens: readonly AppView[];
  onOpen: () => void;
  onOpenApp: (appId: string) => void;
  t: TFunction;
}) {
  const open = () => onOpen();
  return (
    <g transform={`translate(${corner.x} ${corner.y}) skewY(${SLOPE})`}>
      <WallScreens apps={screens} boxes={geom.screens} onOpen={onOpenApp} t={t} />
      {/* biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent. */}
      <g
        role="button"
        tabIndex={0}
        aria-label={t('living.clockFace')}
        onClick={open}
        onKeyDown={activate(open)}
        transform={`translate(${geom.clockCx} ${geom.clockCy})`}
        className="cursor-pointer outline-none"
      >
        <WallClock round={round} counting={counting} />
      </g>
      {/* biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent. */}
      <g
        role="button"
        tabIndex={0}
        aria-label={t('living.board.open')}
        onClick={open}
        onKeyDown={activate(open)}
        transform={`translate(${geom.boardX} ${geom.boardY})`}
        className="cursor-pointer outline-none"
      >
        <WallBoard lanes={lanes} width={geom.boardW} />
      </g>
    </g>
  );
}

/** The open floor: one plate under every zone, its tiles faintly marked, windows along its two back walls. */
function FloorPlate({ plate, reserve }: { plate: Plate; reserve?: readonly [number, number] }) {
  const { x, y, width, depth } = plate;
  const back = project(x, y);
  const right = project(x + width, y);
  const front = project(x + width, y + depth);
  const left = project(x, y + depth);
  const lines = [
    ...Array.from({ length: Math.floor(width / 2) }, (_, index) => {
      const at = x + (index + 1) * 2;
      return [project(at, y), project(at, y + depth)] as const;
    }),
    ...Array.from({ length: Math.floor(depth / 2) }, (_, index) => {
      const at = y + (index + 1) * 2;
      return [project(x, at), project(x + width, at)] as const;
    }),
  ];
  const run = (a: Point, b: Point) =>
    Math.hypot(b.x - a.x, b.y - a.y) * Math.cos((SLOPE * Math.PI) / 180);
  return (
    <g aria-hidden>
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--scene-sky-top)" />
          <stop offset="1" stopColor="var(--scene-sky-bottom)" />
        </linearGradient>
      </defs>
      <polygon points={points(back, right, front, left)} fill="var(--scene-floor)" />
      {lines.map(([a, b]) => (
        <line
          key={`${a.x},${a.y}`}
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="var(--scene-floor-line)"
        />
      ))}
      <WindowWall from={back} length={run(back, left)} left />
      <WindowWall from={back} length={run(back, right)} left={false} reserve={reserve} />
      <polygon
        points={points(left, front, lift(front, -0.25), lift(left, -0.25))}
        fill="var(--scene-wall-side)"
      />
      <polygon
        points={points(front, right, lift(right, -0.25), lift(front, -0.25))}
        fill="var(--scene-wall)"
      />
    </g>
  );
}

/** A department's zone on the open floor: a carpet in its colour, its name painted along the front edge. */
function ZoneCarpet({ room }: { room: Room }) {
  const color = DEPARTMENT_HEX[room.department.color];
  const inset = 0.15;
  const corners = [
    project(room.x + inset, room.y + inset),
    project(room.x + room.width - inset, room.y + inset),
    project(room.x + room.width - inset, room.y + room.depth - inset),
    project(room.x + inset, room.y + room.depth - inset),
  ];
  const label = project(room.x + 0.35, room.y + room.depth - 0.32);
  const name =
    room.department.name.length > 22
      ? `${room.department.name.slice(0, 21)}…`
      : room.department.name;
  return (
    <g data-zone={room.department.id}>
      <polygon
        points={points(...corners)}
        fill={color}
        fillOpacity={0.13}
        stroke={color}
        strokeOpacity={0.55}
      />
      <polyline
        points={points(corners[3]!, corners[0]!, corners[1]!)}
        fill="none"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
      />
      <text
        transform={`matrix(0.894 0.447 -0.894 0.447 ${label.x} ${label.y})`}
        fontSize={12}
        fontWeight={800}
        letterSpacing={1.5}
        fill={color}
        className="font-display uppercase"
      >
        {name}
      </text>
    </g>
  );
}

/** A long planter with bushes, standing in the walkway between two zones, from `y` for `length` tiles. */
function Planter({ x, y, length }: { x: number; y: number; length: number }) {
  const bushes = Math.max(1, Math.round(length / 0.9));
  return (
    <g aria-hidden data-planter>
      <IsoBox x={x} y={y} w={0.42} d={length} h={0.42} color="var(--scene-planter)" />
      {Array.from({ length: bushes }, (_, index) => {
        const at = lift(project(x + 0.21, y + ((index + 0.5) * length) / bushes), 0.62);
        return (
          <g key={at.y}>
            <circle cx={at.x - 5} cy={at.y + 3} r={9} fill="var(--scene-leaf-dark)" />
            <circle cx={at.x + 5} cy={at.y + 2} r={9} fill="var(--scene-leaf)" />
            <circle cx={at.x} cy={at.y - 5} r={8} fill="var(--scene-leaf)" />
          </g>
        );
      })}
    </g>
  );
}

/** An office chair: its base, seat and back, behind a desk. */
function Chair({ x, y }: { x: number; y: number }) {
  const base = project(x + 0.25, y + 0.25);
  return (
    <g aria-hidden>
      <ellipse cx={base.x} cy={base.y} rx={11} ry={5.5} fill="var(--scene-chair)" opacity={0.55} />
      <IsoBox x={x + 0.22} y={y + 0.22} w={0.06} d={0.06} h={0.3} color="var(--scene-chair)" />
      <IsoBox x={x} y={y - 0.12} z={0.3} w={0.5} d={0.12} h={0.62} color="var(--scene-chair)" />
      <IsoBox x={x} y={y} z={0.3} w={0.5} d={0.5} h={0.08} color="var(--scene-chair)" />
    </g>
  );
}

/** Whether a desk keeps a little plant: some do, the same ones every time. */
const hasPlant = (desk: Desk) => Math.round(desk.x * 10 + desk.y * 7) % 3 === 0;

/**
 * A desk on a bench: its top on two side panels, a laptop open toward whoever sits there, a monitor beside it, a mug.
 * Only drawn: it lets the pointer through to the person or the Hire control it is painted over.
 */
function DeskTop({ desk, lit = false }: { desk: Desk; lit?: boolean }) {
  const { x, y } = desk;
  const { width, depth } = DESK_SIZE;
  const top = 0.5;
  const surface = [
    lift(project(x, y), top),
    lift(project(x + width, y), top),
    lift(project(x + width, y + depth), top),
    lift(project(x, y + depth), top),
  ];
  const mug = lift(project(x + width - 0.2, y + 0.5), top);
  const sprout = lift(project(x + 0.16, y + 0.16), top);
  const lamp = lift(project(x + 0.18, y + 0.2), top);
  const center = lift(project(x + width / 2, y + depth / 2), top);
  const glow = lift(project(x + 0.75, y + 0.22), top + 0.3);
  return (
    <g aria-hidden className="pointer-events-none" data-desk-top>
      <IsoBox
        x={x + 0.04}
        y={y + 0.04}
        w={0.06}
        d={depth - 0.08}
        h={top}
        color="var(--scene-desk-side)"
      />
      <IsoBox
        x={x}
        y={y + depth - 0.12}
        z={0.18}
        w={width}
        d={0.04}
        h={0.28}
        color="var(--scene-desk-side)"
      />
      <IsoBox
        x={x + width - 0.1}
        y={y + 0.04}
        w={0.06}
        d={depth - 0.08}
        h={top}
        color="var(--scene-desk-side)"
      />
      <IsoBox
        x={x}
        y={y}
        z={top - 0.05}
        w={width}
        d={depth}
        h={0.05}
        color="var(--scene-desk-side)"
        top="var(--scene-desk)"
      />
      {lit && (
        <g className="desk-light" data-light>
          <ellipse
            cx={center.x}
            cy={center.y}
            rx={46}
            ry={23}
            fill="var(--warning)"
            opacity={0.22}
          />
          <polygon points={points(...surface)} fill="var(--warning)" opacity={0.4} />
          <line
            x1={lamp.x}
            y1={lamp.y}
            x2={lamp.x}
            y2={lamp.y - 22}
            stroke="var(--muted-foreground)"
          />
          <path
            d={`M${lamp.x - 7} ${lamp.y - 18} L${lamp.x + 7} ${lamp.y - 18} L${lamp.x + 3} ${lamp.y - 25} L${lamp.x - 3} ${lamp.y - 25} Z`}
            fill="var(--warning)"
          />
        </g>
      )}
      <IsoBox
        x={x + 1.3}
        y={y + 0.12}
        z={top}
        w={0.08}
        d={0.08}
        h={0.14}
        color="var(--scene-monitor)"
      />
      <IsoBox
        x={x + 1.1}
        y={y + 0.14}
        z={top + 0.14}
        w={0.5}
        d={0.05}
        h={0.34}
        color="var(--scene-monitor)"
      />
      <IsoBox
        x={x + 0.5}
        y={y + 0.24}
        z={top}
        w={0.5}
        d={0.32}
        h={0.02}
        color="var(--scene-monitor)"
      />
      <IsoBox
        x={x + 0.5}
        y={y + 0.22}
        z={top}
        w={0.5}
        d={0.03}
        h={0.26}
        color="var(--scene-monitor)"
      />
      <circle cx={glow.x} cy={glow.y + 1} r={1.6} fill="var(--card)" opacity={0.7} />
      {!lit && hasPlant(desk) && (
        <g>
          <IsoBox
            x={x + 0.08}
            y={y + 0.08}
            z={top}
            w={0.16}
            d={0.16}
            h={0.12}
            color="var(--scene-planter)"
          />
          <circle cx={sprout.x} cy={sprout.y - 9} r={5} fill="var(--scene-leaf)" />
        </g>
      )}
      <ellipse
        cx={mug.x}
        cy={mug.y - 2}
        rx={3.2}
        ry={1.8}
        fill="var(--card)"
        stroke="var(--muted-foreground)"
        strokeWidth={0.8}
      />
    </g>
  );
}

/** The small crown over the floor's lead. */
function LeadCrown({ x, y }: { x: number; y: number }) {
  return (
    <path
      className="pointer-events-none"
      d={`M${x - 7} ${y + 5} L${x - 8} ${y - 3} L${x - 3.5} ${y + 1} L${x} ${y - 5} L${x + 3.5} ${y + 1} L${x + 8} ${y - 3} L${x + 7} ${y + 5} Z`}
      fill="var(--primary)"
      stroke="var(--card)"
      strokeWidth={1.2}
      strokeLinejoin="round"
    />
  );
}

/** A person in the drawing, at their desk. */
function PersonMark({
  seat,
  person,
  onPerson,
}: {
  seat: Point;
  person: StaffMemberView;
  onPerson: SceneProps['onPerson'];
}) {
  const selectors = useInjection(OfficeSelectors);
  const taskTree = useInjection(TaskTree);
  const floorLeads = useInjection(FloorLeads);
  const workSigns = useInjection(WorkSigns);
  const { t } = useTranslation();
  const { status, leads, sign, display, detail } = useOfficeView((snapshot) => {
    // The card's task, found once: its state, its display state and its detail all read it.
    const task = selectors.cardTaskOf(snapshot, person.id);
    const status: PersonState = task ? selectors.cardStateOf(snapshot, task) : 'noTask';
    return {
      status,
      leads: floorLeads.isLead(snapshot, person),
      sign: workSigns.workSign(snapshot, person),
      display: task && selectors.displayStateOf(snapshot, task),
      detail: task && taskTree.stateDetailOf(snapshot, task),
    };
  });
  const more = display && moreText(t, display, detail);
  const open = (anchor: Element) => onPerson(person, anchor);
  return (
    <PersonHover person={person}>
      {/* biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent. */}
      <g
        role="button"
        tabIndex={0}
        aria-label={[
          person.name,
          ...(leads ? [t('lead.badge')] : []),
          t(`state.${status}`),
          ...(more ? [more] : []),
        ].join(', ')}
        onClick={(event) => open(event.currentTarget)}
        onKeyDown={activate(open)}
        className="cursor-pointer outline-none [&:focus-visible_.halo]:opacity-100 [&:focus-visible_.focus-ring]:opacity-100 [&:hover_.halo]:opacity-100"
      >
        <circle
          className="halo opacity-0 transition-opacity"
          cx={seat.x}
          cy={seat.y - 20}
          r={25}
          fill="var(--primary)"
          fillOpacity={0.25}
        />
        {/* Keyboard focus only: a solid ring in the focus colour, edged in the page colour so it reads on any furniture. */}
        <g className="focus-ring opacity-0" fill="none">
          <circle
            cx={seat.x}
            cy={seat.y - 20}
            r={26.5}
            stroke="var(--background)"
            strokeWidth={6}
          />
          <circle cx={seat.x} cy={seat.y - 20} r={26.5} stroke="var(--ring)" strokeWidth={3} />
        </g>
        <g>
          <g transform={`translate(${seat.x - 20} ${seat.y - 40})`}>
            <Avatar look={person.look} name={person.name} size={40} className="bg-transparent" />
          </g>
          {leads && <LeadCrown x={seat.x} y={seat.y - 46} />}
        </g>
        <SignBadgeSvg
          sign={sign}
          more={more}
          x={seat.x + SIGN_AT.x}
          y={seat.y + SIGN_AT.y}
          surface="var(--card)"
        />
      </g>
    </PersonHover>
  );
}

/** The box of a label whose first line sits at `at` (a name card or "+ Hire"), as wide and tall as given. */
export function labelBox(at: Point, width: number, height: number): BubbleBox {
  return { x: at.x - width / 2, y: at.y - 12, width, height };
}

const CARD_TINTS: Readonly<Record<CardState, string>> = {
  working: 'var(--primary)',
  needsYou: 'var(--warning)',
  readyForReview: 'var(--success)',
  delivered: 'var(--success)',
  failed: 'var(--destructive)',
  queued: 'var(--muted-foreground)',
  stopped: 'var(--muted-foreground)',
  closed: 'var(--muted-foreground)',
};

const MAX_CARD = 40;

const clipCard = (text: string) =>
  text.length > MAX_CARD ? `${text.slice(0, MAX_CARD - 1)}…` : text;

/**
 * What a name card says: the name, then where their task stands, as every view names it, and the main task's short name
 * or the lead a sub-task reports to, tinted by that state.
 */
type CardContent = {
  readonly name: string;
  /** The card's second line, tinted by the state it tells. */
  readonly line?: { readonly text: string; readonly tone: CardState };
  /** How full the context of their work is, as a percentage, and how near the compaction limits. */
  readonly fill?: { readonly percent: number; readonly tone: FillTone };
};

const FILL_TINTS: Readonly<Record<FillTone, string>> = {
  normal: 'var(--muted-foreground)',
  warning: 'var(--warning)',
  danger: 'var(--destructive)',
};

const fillText = (fill: NonNullable<CardContent['fill']>) => ` · ${fill.percent}%`;

/** What a name card is read from: the person's context and their card's line. */
type CardModels = {
  readonly personContexts: PersonContexts;
  readonly nameCards: NameCards;
  readonly selectors: OfficeSelectors;
};

function cardContent(
  models: CardModels,
  snapshot: OfficeSnapshot,
  person: StaffMemberView,
  t: TFunction,
): CardContent {
  const context = models.personContexts.personContext(snapshot, person);
  const named = {
    name: person.name,
    ...(context ? { fill: { percent: context.fill, tone: context.tone } } : {}),
  };
  const card = models.nameCards.nameCard(snapshot, person);
  if (card) {
    const what =
      'with' in card ? detailText(t, card.with) : 'reportsTo' in card ? card.reportsTo : card.title;
    return {
      ...named,
      line: { text: clipCard(`${t(`state.${card.state}`)} · ${what}`), tone: card.state },
    };
  }
  return named;
}

const cardWidth = (content: CardContent) =>
  Math.max(
    (content.name.length + (content.fill ? fillText(content.fill).length : 0)) * 7 + 16,
    content.line ? content.line.text.length * 5.6 + 16 : 0,
  );

/** The box a name card takes when its first line sits at `at`. */
const cardBox = (at: Point, content: CardContent) =>
  labelBox(at, cardWidth(content), content.line ? 30 : 17);

/** The part of a person a card or bubble must not cover: their face and shoulders, over their seat. */
const faceBox = (seat: Point): BubbleBox => ({
  x: seat.x - 14,
  y: seat.y - 40,
  width: 28,
  height: 34,
});

/** Where the sign beside a person sits from their seat: by their head, left of it, clear of the crown and the bubble. */
const SIGN_AT = { x: -20, y: -33 } as const;

/** The sign beside a person, which cards and bubbles keep clear of as they do of the face. */
const signBox = (seat: Point): BubbleBox => ({
  x: seat.x + SIGN_AT.x - 11,
  y: seat.y + SIGN_AT.y - 11,
  width: 22,
  height: 22,
});

/** A person's name card under them, on a plate, moved clear of the others when it must be. */
function NameLabel({
  at,
  content,
  shift: [dx, dy],
}: {
  at: Point;
  content: CardContent;
  shift: readonly [number, number];
}) {
  const x = at.x + dx;
  const y = at.y + dy;
  const width = cardWidth(content);
  return (
    <g className="pointer-events-none" data-name-card={content.name}>
      <rect
        x={x - width / 2}
        y={y - 12}
        width={width}
        height={content.line ? 30 : 17}
        rx={8.5}
        fill="var(--card)"
        stroke="var(--border)"
        opacity={0.95}
      />
      <text x={x} y={y} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--foreground)">
        {content.name}
        {content.fill && (
          <tspan
            fontWeight={500}
            fill={FILL_TINTS[content.fill.tone]}
            data-fill-tone={content.fill.tone}
          >
            {fillText(content.fill)}
          </tspan>
        )}
      </text>
      {content.line && (
        <text
          x={x}
          y={y + 13}
          textAnchor="middle"
          fontSize={10}
          fill={CARD_TINTS[content.line.tone]}
          data-card={content.line.tone}
        >
          {content.line.text}
        </text>
      )}
    </g>
  );
}

function HireDesk({
  desk,
  departmentId,
  onHire,
}: {
  desk: Desk;
  departmentId: string;
  onHire: SceneProps['onHire'];
}) {
  const { t } = useTranslation();
  const seat = seatOf(desk);
  const card = cardPointOf(desk);
  const hire = () => onHire(departmentId);
  // The desk is drawn across the gap between the sign and its label; this unseen area makes that gap part of the control.
  const left = Math.min(seat.x, card.x) - 12;
  const top = seat.y - 38;
  return (
    // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent.
    <g
      role="button"
      tabIndex={0}
      aria-label={t('floor.hire')}
      onClick={hire}
      onKeyDown={activate(hire)}
      className="cursor-pointer opacity-70 outline-none hover:opacity-100 focus-visible:opacity-100"
    >
      <rect
        data-hit-area
        x={left}
        y={top}
        width={Math.max(seat.x, card.x) + 12 - left}
        height={card.y + 4 - top}
        fill="transparent"
      />
      <circle
        cx={seat.x}
        cy={seat.y - 26}
        r={12}
        fill="var(--card)"
        fillOpacity={0.7}
        stroke="var(--primary)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <path
        d={`M${seat.x - 5} ${seat.y - 26}h10M${seat.x} ${seat.y - 31}v10`}
        stroke="var(--primary)"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <text
        x={card.x}
        y={card.y}
        textAnchor="middle"
        fontSize={11}
        fill="var(--primary)"
        fontWeight={600}
      >
        {t('floor.hire')}
      </text>
    </g>
  );
}

/** A bubble's words in the user's language; a countdown counts from `now`. */
function bubbleText(
  livingFloor: LivingFloor,
  bubble: PersonBubble,
  t: TFunction,
  now: number,
): string {
  switch (bubble.says) {
    case 'step':
      return bubble.step;
    case 'operation':
      return bubble.operation;
    case 'nextRound':
      return t('bubble.nextRound', {
        time: livingFloor.countdownLabel(Date.parse(bubble.at) - now),
      });
    case 'with':
      return `${t('state.working')} · ${detailText(t, { kind: 'with', name: bubble.name, more: bubble.more })}`;
    case 'needsYou':
      return `${t('state.needsYou')} · ${
        bubble.need === 'approve'
          ? t('need.approve', { title: oneLine(bubble.title) })
          : t(`need.${bubble.need}`)
      }`;
    case 'readyForReview':
    case 'failed':
    case 'finishing':
    case 'merging':
      return t(`state.${bubble.says}`);
    default:
      return t(`bubble.${bubble.says}`);
  }
}

/** The most characters a line of a bubble holds; a bubble has two lines at most. */
const MAX_LINE = 30;
const clip = (text: string) =>
  text.length > MAX_LINE ? `${text.slice(0, MAX_LINE - 1).trimEnd()}…` : text;

/** A bubble's height on one line, and what each further line adds. */
const BUBBLE_LINE = 22;
const NEXT_LINE = 14;

/**
 * A bubble's words on one line, or on two so a state's detail ("with Rui +1", what is needed) reads in full: after the
 * state's " · " when the rest fits a line, else at the last space that fits; only a second line too long is cut off.
 */
export function bubbleLines(text: string): readonly string[] {
  if (text.length <= MAX_LINE) return [text];
  const dot = text.indexOf(' · ');
  if (dot > 0 && dot + 2 <= MAX_LINE && text.length - dot - 3 <= MAX_LINE)
    return [text.slice(0, dot + 2), text.slice(dot + 3)];
  const space = text.lastIndexOf(' ', MAX_LINE);
  const at = space > 0 ? space : MAX_LINE;
  return [text.slice(0, at), clip(text.slice(at).trimStart())];
}

const TONES: Record<BubbleTone, { bg: string; fg: string }> = {
  work: { bg: 'var(--foreground)', fg: 'var(--background)' },
  hand: { bg: 'var(--warning)', fg: 'var(--warning-foreground)' },
  done: { bg: 'var(--success)', fg: 'var(--success-foreground)' },
  failed: { bg: 'var(--destructive)', fg: 'var(--destructive-foreground)' },
  new: { bg: 'var(--primary)', fg: 'var(--primary-foreground)' },
};

/** Where a person's bubble starts: just above their head, at their desk. */
const bubbleAt = (seat: Point): Point => ({ x: seat.x + 4, y: seat.y - 46 });

const bubbleWidth = (lines: readonly string[]) =>
  Math.max(...lines.map((line) => line.length)) * 6.6 + 22 + 16;

const bubbleHeight = (lines: readonly string[]) => BUBBLE_LINE + (lines.length - 1) * NEXT_LINE;

/** The bubble's box before it moves, as wide and tall as its lines, for keeping bubbles clear of each other. */
export function bubbleBox(seat: Point, text: string): BubbleBox {
  const at = bubbleAt(seat);
  const lines = bubbleLines(text);
  const height = bubbleHeight(lines);
  return { x: at.x - 10, y: at.y - height, width: bubbleWidth(lines), height };
}

function BubbleIcon({
  tone,
  color,
  thinking,
}: {
  tone: BubbleTone;
  color: string;
  thinking: boolean;
}) {
  const line = {
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  switch (tone) {
    case 'done':
      return <path d="M-1,-11 l3.5,3.5 l6,-7" {...line} />;
    case 'failed':
      return <path d="M-0.5,-14.5 l7,7 M6.5,-14.5 l-7,7" {...line} />;
    case 'hand':
      return <path d="M3,-16.5 v6 M3,-6.6 v0.2" {...line} strokeWidth={2.4} />;
    case 'new':
      return <path d="M3,-15.5 v8 M-1,-11.5 h8" {...line} />;
    case 'work':
      return (
        <g>
          {[-1, 3, 7].map((cx, index) => (
            <circle
              key={cx}
              cx={cx}
              cy={-11}
              r={1.6}
              fill={color}
              className={thinking ? 'typing-dot' : undefined}
              style={{ animationDelay: `${index * 0.2}s` }}
            />
          ))}
        </g>
      );
  }
}

/**
 * A speech bubble over a person: a pill with an icon and a few words, its tail pointing at their head, coloured by what
 * it says. It pops up when it appears; the one asking for the user's hand bobs.
 */
function SpeechBubble({
  seat,
  bubble,
  width,
  shift: [dx, dy],
}: {
  seat: Point;
  bubble: PersonBubble;
  /** The width of the box it was placed by, so the pill and that box always match. */
  width: number;
  shift: readonly [number, number];
}) {
  const livingFloor = useInjection(LivingFloor);
  const { t } = useTranslation();
  // Only a countdown ticks, here in the bubble, so the scene around it is not drawn again every second.
  const now = useNow(1000, bubble.says === 'nextRound');
  const lines = bubbleLines(bubbleText(livingFloor, bubble, t, now));
  const height = bubbleHeight(lines);
  const tone = bubble.tone;
  const thinking = bubble.says === 'thinking';
  const at = bubbleAt(seat);
  const { bg, fg } = TONES[tone];
  return (
    <g transform={`translate(${at.x} ${at.y})`} data-bubble={tone}>
      <g className={tone === 'hand' ? 'animate-bob' : undefined}>
        <g className="bubble-pop">
          <path d={`M${dx - 2},${dy - 1} L2,9 L${dx + 8},${dy - 1}Z`} fill={bg} />
          <g transform={`translate(${dx} ${dy})`}>
            <rect x={-10} y={-height} width={width} height={height} rx={11} fill={bg} />
            {/* The icon stays level with the first line; the lines grow the bubble upward, its tail where it was. */}
            <g transform={`translate(0 ${BUBBLE_LINE - height})`}>
              <BubbleIcon tone={tone} color={fg} thinking={thinking} />
            </g>
            <text fontSize={12} fontWeight={600} fill={fg}>
              {lines.map((line, index) => (
                <tspan key={line} x={17} y={BUBBLE_LINE - height - 6.5 + index * NEXT_LINE}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        </g>
      </g>
    </g>
  );
}

/** A block on the floor, seen from the front: its top and its two faces toward the viewer. */
function IsoBox({
  x,
  y,
  z = 0,
  w,
  d,
  h,
  color,
  top = color,
}: {
  x: number;
  y: number;
  z?: number;
  w: number;
  d: number;
  h: number;
  color: string;
  top?: string;
}) {
  const at = (px: number, py: number, pz: number) => lift(project(px, py), pz);
  const t = [at(x, y, z + h), at(x + w, y, z + h), at(x + w, y + d, z + h), at(x, y + d, z + h)];
  const front = [
    at(x, y + d, z + h),
    at(x + w, y + d, z + h),
    at(x + w, y + d, z),
    at(x, y + d, z),
  ];
  const side = [at(x + w, y, z + h), at(x + w, y + d, z + h), at(x + w, y + d, z), at(x + w, y, z)];
  return (
    <g>
      <polygon points={points(...front)} fill={color} />
      <polygon points={points(...side)} fill={color} style={{ filter: 'brightness(0.82)' }} />
      <polygon points={points(...t)} fill={top} />
    </g>
  );
}

/** How far the scene grows past its natural size when it fits the window at 100%. */
const MAX_SCALE = 2.2;

/**
 * The smallest the scene draws at 100% on a phone, of its natural size: it stays readable and overflows the view, which
 * pans by dragging and zooms by pinching (zooming out still shows the whole floor). Wider screens fit it to the view.
 */
export const MIN_SCALE = 0.8;

/** The walkway planters between zones side by side on one row: in the middle of each gap, as deep as the shallower. */
function planters(layout: OfficeLayout): ({ x: number; y: number; length: number } | undefined)[] {
  return layout.rooms.map((area, index) => {
    const next = layout.rooms[index + 1];
    if (!next || next.y !== area.y) return undefined;
    return {
      x: area.x + area.width + CORRIDOR / 2 - 0.21,
      y: area.y + 0.4,
      length: Math.min(area.depth, next.depth) - 0.8,
    };
  });
}

/** Draws the component again at `at`, with one timer that runs only while there is a time to wait for. */
function useRedrawAt(at: number | undefined): void {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (at === undefined) return;
    const timer = setTimeout(redraw, at - Date.now());
    return () => clearTimeout(timer);
  }, [at]);
}

/**
 * The floor drawn as an isometric open-space office: one floor under tall windows, a carpet zone per department with
 * benches of desks, a desk per person, and planters between the zones.
 */
export function OfficeScene({
  floor,
  layout,
  zoom,
  onPerson,
  onHire,
  onOpenBoard,
  onOpenApp,
  highlight,
}: SceneProps) {
  const selectors = useInjection(OfficeSelectors);
  const nameCards = useInjection(NameCards);
  const personContexts = useInjection(PersonContexts);
  const floorApps = useInjection(Apps);
  const livingFloor = useInjection(LivingFloor);
  const personBubbles = useInjection(PersonBubbles);
  const { t } = useTranslation();
  const { minX, minY, width, height } = layout.bounds;
  const wallCorner = project(layout.plate.x, layout.plate.y);
  const wallLength = wallRun(
    wallCorner,
    project(layout.plate.x + layout.plate.width, layout.plate.y),
  );
  const desks = layout.rooms.flatMap((room) => room.desks);
  // The people sitting on the floor, each at their desk.
  const sitting = desks.flatMap((desk) =>
    desk.person ? [{ person: desk.person, seat: seatOf(desk), at: cardPointOf(desk) }] : [],
  );
  // What the scene reads from the office, as plain data: it is drawn again only when this changes, not on every change.
  const office = useOfficeView((snapshot) => {
    const now = Date.now();
    return {
      screens: floorApps.wallAppsOn(snapshot, floor.id),
      lanes: livingFloor.floorBoard(snapshot, floor.id),
      round: livingFloor.nextRound(snapshot, floor.id),
      counting: snapshot.tasks.some(
        (task) =>
          task.floorId === floor.id && task.repeat?.nextRunAt !== undefined && !task.repeat.paused,
      ),
      bubbles: desks.map((desk) =>
        desk.person ? personBubbles.personBubble(snapshot, desk.person, now) : undefined,
      ),
      lit: desks.map(
        (desk) => desk.person !== undefined && livingFloor.needsYou(snapshot, desk.person),
      ),
      cards: sitting.map((each) =>
        cardContent({ personContexts, nameCards, selectors }, snapshot, each.person, t),
      ),
      handoffs: livingFloor
        .handoffs(snapshot, floor.id)
        .map((handoff) => ({ from: handoff.from.id, to: handoff.to.id })),
      huddled: livingFloor
        .huddles(snapshot, floor.id)
        .flatMap((group) => group.people.map((person) => person.id)),
      newHireEndsAt: personBubbles.newHireEndsAt(
        desks.flatMap((desk) => (desk.person ? [desk.person] : [])),
        now,
      ),
    };
  });
  // A "just hired" bubble ends with time alone, so the scene draws itself again when the first one ends.
  useRedrawAt(office.newHireEndsAt);
  const screens = office.screens;
  const geom = wallGeom(wallLength, screens.length);
  // A countdown is laid out from the time of this drawing, at its longest: it only gets shorter as its bubble ticks on its
  // own, so the pill keeps this box's width and the ticking text always fits inside it.
  const now = Date.now();
  const bubbles = desks.flatMap((desk, index) => {
    const bubble = office.bubbles[index];
    if (!desk.person || !bubble) return [];
    const seat = seatOf(desk);
    const text = bubbleText(livingFloor, bubble, t, now);
    return [{ person: desk.person, seat, bubble, box: bubbleBox(seat, text) }];
  });
  // Faces and "+ Hire" stay where they are; name cards move clear of them and of each other, then bubbles of all of those.
  const faces = sitting.flatMap(({ seat }) => [faceBox(seat), signBox(seat)]);
  const hires = desks.flatMap((desk) =>
    desk.person ? [] : [labelBox(cardPointOf(desk), t('floor.hire').length * 7 + 16, 17)],
  );
  // A card near a wall first moves inside the scene, so its whole line shows, and moves on only where it stays inside.
  const scene = { x: minX, y: minY, width, height };
  const cards = placeAll(
    sitting.map((each, index) => {
      const content = office.cards[index]!;
      const box = cardBox(each.at, content);
      const inset = insideOf(box, scene);
      return { ...each, content, inset, box: moved(box, inset) };
    }),
    [...hires, ...faces],
    CARD_SHIFTS,
    scene,
  );
  const placed = placeAll(bubbles, [
    ...cards.map((card) => moved(card.box, card.shift)),
    ...hires,
    ...faces,
  ]);
  const seats = new Map(
    desks.flatMap((desk) => (desk.person ? [[desk.person.id, seatOf(desk)] as const] : [])),
  );
  // People in a huddle are at work, so always at their desks.
  const huddled = new Set(office.huddled);
  const gathered = [...seats]
    .filter(([id]) => huddled.has(id))
    .map(([key, seat]) => ({ key, seat }));
  // A hand-over runs from the desk of whoever gave the work to the desk of whoever does it, while both sit at theirs.
  const handoffs = office.handoffs.flatMap((handoff) => {
    const from = seats.get(handoff.from);
    const to = seats.get(handoff.to);
    return from && to ? [{ key: `${handoff.from}>${handoff.to}`, from, to }] : [];
  });
  const ringed = highlight === undefined ? undefined : seats.get(highlight);
  const dividers = planters(layout);
  // The phone's smallest size, read by the `max-sm:` classes below; wider screens leave it unused.
  const sceneMinimum: Record<'--scene-min-w' | '--scene-min-h', string> = {
    '--scene-min-w': `${width * MIN_SCALE * zoom}px`,
    '--scene-min-h': `${height * MIN_SCALE * zoom}px`,
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <svg> drawing cannot be a <fieldset>; role="group" names the scene for screen readers.
    <svg
      role="group"
      aria-label={t('floor.sceneLabel', { name: floor.name })}
      viewBox={`${minX} ${minY} ${width} ${height}`}
      style={{
        width: `${zoom * 100}%`,
        height: `${zoom * 100}%`,
        maxWidth: width * MAX_SCALE * zoom,
        maxHeight: height * MAX_SCALE * zoom,
        ...sceneMinimum,
      }}
      className="m-auto block shrink-0 select-none max-sm:min-h-(--scene-min-h) max-sm:min-w-(--scene-min-w)"
    >
      <FloorPlate plate={layout.plate} reserve={geom.reserve} />
      {/* Hung on the wall right after it is drawn, so the people and their bubbles always sit in front of it. */}
      <WallFixtures
        corner={wallCorner}
        geom={geom}
        counting={office.counting}
        round={office.round}
        lanes={office.lanes}
        screens={screens}
        onOpen={onOpenBoard}
        onOpenApp={onOpenApp}
        t={t}
      />
      {layout.rooms.map((room) => (
        <ZoneCarpet key={room.department.id} room={room} />
      ))}
      {layout.rooms.map((room, index) => (
        <g key={room.department.id}>
          {room.desks.map((desk) => (
            <g key={`${desk.x}:${desk.y}`} data-desk>
              <Chair x={desk.x + 0.5} y={desk.y - 0.5} />
              {desk.person ? (
                <PersonMark seat={seatOf(desk)} person={desk.person} onPerson={onPerson} />
              ) : (
                <HireDesk desk={desk} departmentId={room.department.id} onHire={onHire} />
              )}
              <DeskTop desk={desk} lit={office.lit[desks.indexOf(desk)]} />
            </g>
          ))}
          {dividers[index] && <Planter {...dividers[index]} />}
        </g>
      ))}
      <g className="pointer-events-none">
        {cards.map((card) => (
          <NameLabel
            key={card.person.id}
            at={card.at}
            content={card.content}
            shift={[card.inset[0] + card.shift[0], card.inset[1] + card.shift[1]]}
          />
        ))}
      </g>
      <g aria-hidden className="pointer-events-none">
        {handoffs.map(({ key, from, to }) => (
          <line
            key={key}
            data-handoff
            x1={from.x}
            y1={from.y - 14}
            x2={to.x}
            y2={to.y - 14}
            stroke="var(--primary)"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray="6 5"
            strokeOpacity={0.85}
            className="handoff-flow"
          />
        ))}
        {ringed && (
          <ellipse
            data-highlight
            cx={ringed.x}
            cy={ringed.y + 2}
            rx={36}
            ry={18}
            fill="none"
            stroke="var(--warning)"
            strokeWidth={3}
            className="desk-light"
          />
        )}
      </g>
      <g aria-hidden className="pointer-events-none">
        {gathered.map(({ key, seat }) => (
          <ellipse
            key={key}
            data-huddle
            cx={seat.x}
            cy={seat.y + 2}
            rx={30}
            ry={15}
            fill="none"
            stroke="var(--primary)"
            strokeWidth={2}
            strokeDasharray="3 4"
          />
        ))}
      </g>
      <g aria-hidden className="pointer-events-none">
        {placed.map(({ person, seat, bubble, box, shift }) => (
          <SpeechBubble
            key={person.id}
            seat={seat}
            bubble={bubble}
            width={box.width}
            shift={shift}
          />
        ))}
      </g>
    </svg>
  );
}
