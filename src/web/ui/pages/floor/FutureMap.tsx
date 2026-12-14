import type { TFunction } from 'i18next';
import { Crown, Users } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type { StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { isLead } from '../../../domain/models/Lead';
import { type NameCard, nameCard } from '../../../domain/models/NameCard';
import { currentTaskOf } from '../../../domain/models/Selectors';
import { type SignState, signStateOf, workSign } from '../../../domain/models/WorkSign';
import { useSnapshot } from '../../app/OfficeHooks';
import { Avatar } from '../../components/people/Avatar';
import { leavesIn } from '../../components/people/ReleaseCountdown';
import { PersonHover } from '../../people/PersonHover';
import { DEPARTMENT_HEX } from './DepartmentPalette';
import {
  type Box,
  buildingParts,
  buildingTop,
  CENTER,
  type DepartmentZone,
  type FutureLayout,
  LIFT,
  type LoungeZone,
  type Point,
  padPoints,
  pointList,
  prism,
  TILT,
  type Unit,
} from './FutureLayout';
import { SIGN_HUE, SignBadgeSvg } from './WorkSignMark';

/** The grey a helper's line (their lead's name) is written in. */
const HELPER_HUE = 'var(--fx-helper)';

/** The dark glass portraits and badges sit on. */
const GLASS_INK = 'var(--fx-glass)';

/** The pad's colour where a department has none: the lounge's frosted grey. */
const LOUNGE_HUE = 'var(--fx-lounge)';

/** The light motes that rise from a building while its people work. */
const MOTES = [0, 1, 2, 3] as const;

/** How far above their feet a person's portrait floats. */
const HEAD = 32;

type MapProps = {
  readonly layout: FutureLayout;
  /** Who works on one piece of work with others now. */
  readonly huddled: ReadonlySet<string>;
  /** Who works with the person pointed at (their lead, their helpers): their spots light up quietly, no lines drawn. */
  readonly kin: ReadonlySet<string>;
  /** Whom the console reads. */
  readonly selected: string | undefined;
  /** The department pointed at: it comes forward and the others recede. */
  readonly hot: string | undefined;
  /** Whether motes rise from busy buildings and spinners turn: off when the system asks for less motion. */
  readonly flowing: boolean;
  readonly onPerson: (person: StaffMemberView, anchor: Element) => void;
  readonly onHire: (departmentId: string) => void;
  /** Someone was pointed at or focused: the console reads them. */
  readonly onFocusPerson: (person: StaffMemberView) => void;
  readonly onHot: (departmentId: string | undefined) => void;
};

/** Enter or Space does what a click does. */
export function activate(action: (target: Element) => void) {
  return (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action(event.currentTarget);
    }
  };
}

/** A line of text cut to `max` characters. */
export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The words a person is read out by: name, lead, state, what they are doing, task and when they leave. */
export function unitLabel(
  t: TFunction,
  person: StaffMemberView,
  facts: { lead: boolean; state: SignState; pose?: string; task?: string; leaves?: string },
): string {
  return [
    person.name,
    ...(facts.lead ? [t('lead.badge')] : []),
    t(`future.state.${facts.state}`),
    ...(facts.pose ? [facts.pose] : []),
    ...(facts.task ? [facts.task] : []),
    ...(facts.leaves ? [t('floor.leavesIn', { time: facts.leaves })] : []),
  ].join(', ');
}

/** The line under a person's name: their task's title, or on a sub-task their lead's name. */
export const lineOf = (card: NameCard | undefined) => card && ('title' in card ? card.title : card.reportsTo);

/** A department's colour as ink that reads on the glass in either theme: as it is on dark, deepened on light. */
export const readable = (color: string) => `color-mix(in oklab, ${color} var(--fx-dept-mix), var(--fx-ink))`;

/** Where a person's portrait floats, above their feet. */
export const headOf = (feet: Point): Point => ({ x: feet.x, y: feet.y - HEAD });

/** A pad of frosted glass on the ground, tinted with its department's colour, its front edge lit. */
function Pad({ box, color }: { box: Box; color: string }) {
  const below = { ...box, y: box.y + 14 };
  return (
    <g aria-hidden className="pointer-events-none">
      <polygon points={padPoints(below)} fill="url(#fx-side)" stroke={color} strokeOpacity={0.75} strokeWidth={1.5} />
      <polygon points={padPoints(box)} fill={color} fillOpacity={0.09} />
      <polygon
        points={padPoints(box)}
        fill="url(#fx-pad)"
        stroke="var(--fx-line)"
        strokeOpacity={0.4}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
      <polygon points={padPoints(box)} fill="url(#fx-tiles)" />
      <polygon
        points={padPoints({ x: box.x + 10, y: box.y + 6, width: box.width - 20, height: box.height - 12 }, 16)}
        fill="none"
        stroke={color}
        strokeOpacity={0.22}
      />
    </g>
  );
}

/** A department's building at the back of its pad: prisms of tinted glass, lit from inside while its people work. */
function Building({
  at,
  shape,
  color,
  live,
  flowing,
}: {
  at: Point;
  shape: number;
  color: string;
  live: boolean;
  flowing: boolean;
}) {
  const top = buildingTop(at, shape);
  return (
    <g aria-hidden data-live={live ? '' : undefined} className="fx-building pointer-events-none">
      <ellipse cx={at.x} cy={at.y} rx={64} ry={64 * TILT} fill={color} fillOpacity={0.4} filter="url(#fx-haze)" />
      {buildingParts(at, shape).map((part) => {
        const { sides, top: lid } = prism(part.at, part.r, part.height);
        return (
          <g key={`${part.at.x},${part.at.y}`}>
            {sides.map((face, index) => (
              <polygon
                key={face[0]!.x}
                points={pointList(face)}
                fill={color}
                fillOpacity={[0.2, 0.3, 0.42][index]}
                stroke="var(--fx-line)"
                strokeOpacity={0.16}
              />
            ))}
            {sides.map((face) => (
              <polygon key={`sheen-${face[0]!.x}`} points={pointList(face)} fill="url(#fx-face)" />
            ))}
            <line
              x1={sides[2]![0]!.x}
              y1={sides[2]![0]!.y}
              x2={sides[2]![3]!.x}
              y2={sides[2]![3]!.y}
              stroke="var(--fx-line)"
              strokeOpacity={0.55}
            />
            <polygon
              points={pointList(lid)}
              fill={color}
              fillOpacity={0.55}
              stroke="var(--fx-line)"
              strokeOpacity={0.85}
            />
          </g>
        );
      })}
      {live && (
        <g data-beacon>
          <polygon
            points={`${top.x - 10},${top.y} ${top.x + 10},${top.y} ${top.x + 2},${top.y - 70} ${top.x - 2},${top.y - 70}`}
            fill="url(#fx-beam-work)"
            className="fx-pulse"
          />
          {flowing &&
            MOTES.map((mote) => (
              <circle
                key={mote}
                data-mote
                className="fx-mote"
                cx={top.x - 18 + mote * 12}
                cy={top.y - 4}
                r={1.8}
                fill="var(--fx-cyan)"
                style={{ animationDelay: `${mote * 0.55}s` }}
              />
            ))}
        </g>
      )}
    </g>
  );
}

/** The department's name floating over its building, on a strip of glass. */
function Banner({ at, text, color }: { at: Point; text: string; color: string }) {
  const width = text.length * 8.6 + 30;
  return (
    <g aria-hidden className="fx-banner pointer-events-none">
      <rect
        x={at.x - width / 2}
        y={at.y - 34}
        width={width}
        height={24}
        rx={12}
        fill={GLASS_INK}
        fillOpacity={0.62}
        stroke={color}
        strokeOpacity={0.8}
      />
      <line
        x1={at.x - width / 2 + 12}
        y1={at.y - 33}
        x2={at.x + width / 2 - 12}
        y2={at.y - 33}
        stroke="var(--fx-line)"
        strokeOpacity={0.45}
      />
      <text
        x={at.x}
        y={at.y - 18}
        textAnchor="middle"
        fontSize={12}
        letterSpacing={2}
        fontWeight={600}
        fill={readable(color)}
        className="font-mono uppercase"
      >
        {text}
      </text>
    </g>
  );
}

/** A person's task as a column of light rising from where they stand, its line floating at the top. */
function Hologram({ feet, text, color, state }: { feet: Point; text: string; color: string; state: SignState }) {
  const top = feet.y - LIFT;
  const line = clip(text, 15);
  const width = line.length * 6.7 + 16;
  return (
    <g aria-hidden data-holo className="fx-holo pointer-events-none">
      <polygon
        points={`${feet.x - 18},${feet.y} ${feet.x + 18},${feet.y} ${feet.x + 5},${top} ${feet.x - 5},${top}`}
        fill={`url(#fx-beam-${state})`}
        filter="url(#fx-bloom)"
      />
      <polygon
        points={`${feet.x - 12},${feet.y} ${feet.x + 12},${feet.y} ${feet.x + 3},${top} ${feet.x - 3},${top}`}
        fill={`url(#fx-beam-${state})`}
      />
      <line x1={feet.x} y1={feet.y} x2={feet.x} y2={top} stroke={color} strokeOpacity={0.7} strokeWidth={1} />
      <rect
        x={feet.x - width / 2}
        y={top - 19}
        width={width}
        height={19}
        rx={4}
        fill={GLASS_INK}
        fillOpacity={0.66}
        stroke={color}
        strokeOpacity={0.55}
      />
      <text x={feet.x} y={top - 6} textAnchor="middle" fontSize={11} fill={color} className="font-mono">
        {line}
      </text>
    </g>
  );
}

/** How far through their plan someone is, as segments like an energy bar; long plans are shown in eighths. */
function EnergyBar({ at, done, total, live }: { at: Point; done: number; total: number; live: boolean }) {
  const count = Math.min(8, total);
  const lit = Math.round((done / total) * count);
  const gap = 2;
  const width = (54 - gap * (count - 1)) / count;
  return (
    <g aria-hidden data-energy className="pointer-events-none">
      {Array.from({ length: count }, (_, index) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positions on the bar
          key={index}
          data-step={index < lit ? 'completed' : index === lit && live ? 'in_progress' : 'pending'}
          className={index === lit && live ? 'fx-step-live' : undefined}
          x={at.x - 27 + index * (width + gap)}
          y={at.y}
          width={width}
          height={4}
          rx={1}
          fill={index < lit ? 'var(--fx-done)' : index === lit && live ? 'var(--fx-hand)' : 'var(--fx-line)'}
          fillOpacity={index < lit || (index === lit && live) ? 0.95 : 0.16}
        />
      ))}
    </g>
  );
}

/**
 * A person standing on a pad: a selection ellipse under them in their state's colour, their portrait behind glass above
 * it with their state's sign on a badge (a turning arc around them while they work), their task as a column of light (on
 * a sub-task only their lead's name, in grey), their name and an energy bar of their plan below. With no task they stand
 * dimmed. Pointed at or focused, the console reads them; resting on them shows their card, and a click follows them in
 * the side pane.
 */
function UnitMark({
  unit,
  color,
  dim,
  lit,
  selected,
  kin,
  huddled,
  onPerson,
  onFocusPerson,
  onHot,
}: {
  unit: Unit;
  color: string;
  dim: boolean;
  /** Whether their department is the one pointed at. */
  lit: boolean;
  selected: boolean;
  /** Whether they work with the person pointed at: their spot lights up quietly. */
  kin: boolean;
  /** Whether they work on one piece of work with others now: a halo marks the huddle. */
  huddled: boolean;
  onPerson: MapProps['onPerson'];
  onFocusPerson: MapProps['onFocusPerson'];
  onHot: MapProps['onHot'];
}) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { person, at, order } = unit;
  const head = headOf(at);
  const card = nameCard(snapshot, person);
  const sign = workSign(snapshot, person);
  const { state, pose } = sign;
  const hue = SIGN_HUE[state];
  const leads = isLead(snapshot, person);
  const task = lineOf(card);
  const poseWords = pose ? t(`living.pose.${pose}`) : undefined;
  const leaves = leavesIn(person.releaseAt, t);
  const plan = currentTaskOf(snapshot, person.id)?.plan ?? [];
  const done = plan.filter((item) => item.status === 'completed').length;
  const open = (anchor: Element) => onPerson(person, anchor);
  return (
    <PersonHover person={person}>
      {/* biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent. */}
      <g
        role="button"
        tabIndex={0}
        data-unit={person.id}
        data-state={state}
        data-dim={dim ? '' : undefined}
        data-lit={lit ? '' : undefined}
        data-selected={selected ? '' : undefined}
        data-kin={kin ? '' : undefined}
        aria-label={unitLabel(t, person, { lead: leads, state, pose: poseWords, task, leaves })}
        onClick={(event) => open(event.currentTarget)}
        onKeyDown={activate(open)}
        onPointerEnter={() => {
          onFocusPerson(person);
          onHot(person.departmentId);
        }}
        onPointerLeave={() => onHot(undefined)}
        onFocus={() => onFocusPerson(person)}
        className="fx-unit cursor-pointer outline-none"
      >
        <g className="fx-rise" style={{ animationDelay: `${0.7 + order * 0.06}s` }}>
          {state === 'hand' && (
            <g data-beacon>
              {[0, 0.9].map((delay) => (
                <ellipse
                  key={delay}
                  className="fx-beacon"
                  style={{ animationDelay: `${delay}s` }}
                  cx={at.x}
                  cy={at.y}
                  rx={30}
                  ry={30 * TILT}
                  fill="none"
                  stroke={hue}
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
          <ellipse
            cx={at.x}
            cy={at.y}
            rx={30}
            ry={30 * TILT}
            fill={hue}
            fillOpacity={0.14}
            stroke={hue}
            strokeWidth={selected ? 2.6 : 1.5}
            strokeOpacity={0.95}
            className="fx-ring"
          />
          {kin && (
            <ellipse
              data-kin-glow
              className="fx-kin"
              cx={at.x}
              cy={at.y}
              rx={44}
              ry={44 * TILT}
              fill="var(--fx-cyan)"
              fillOpacity={0.12}
              stroke="var(--fx-cyan)"
              strokeOpacity={0.7}
              strokeWidth={1.2}
            />
          )}
          {selected && (
            <ellipse
              data-picked
              className="fx-picked"
              cx={at.x}
              cy={at.y}
              rx={40}
              ry={40 * TILT}
              fill="none"
              stroke={hue}
              strokeOpacity={0.55}
              strokeWidth={1.5}
            />
          )}
          {card &&
            ('title' in card ? (
              <Hologram feet={at} text={card.title} color={hue} state={state} />
            ) : (
              <Hologram feet={at} text={card.reportsTo} color={HELPER_HUE} state={state} />
            ))}
          <line x1={at.x} y1={at.y} x2={head.x} y2={head.y + 21} stroke={hue} strokeOpacity={0.55} strokeWidth={1.5} />
          <circle cx={head.x} cy={head.y} r={21} fill="url(#fx-token)" stroke={color} strokeWidth={2} />
          <g clipPath="url(#fx-round)" className={state === 'failed' ? 'fx-glitch' : undefined}>
            <g transform={`translate(${head.x - 20} ${head.y - 20})`}>
              <Avatar look={person.look} name={person.name} size={40} className="bg-transparent" />
            </g>
          </g>
          <circle cx={head.x} cy={head.y} r={21} fill="url(#fx-spec)" className="pointer-events-none" />
          <path
            d={`M${head.x - 17} ${head.y - 9} A19 19 0 0 1 ${head.x + 6} ${head.y - 18}`}
            fill="none"
            stroke="var(--fx-line)"
            strokeOpacity={0.85}
            strokeWidth={1.4}
            strokeLinecap="round"
            className="pointer-events-none"
          />
          {huddled && (
            <circle
              data-huddle
              cx={head.x}
              cy={head.y}
              r={26}
              fill="none"
              stroke="var(--fx-cyan)"
              strokeOpacity={0.6}
              strokeWidth={1.2}
            />
          )}
          {state === 'work' && (
            <g aria-hidden data-spin className="fx-spin" style={{ transformOrigin: `${head.x}px ${head.y}px` }}>
              <path
                d={`M${head.x} ${head.y - 26} A26 26 0 0 1 ${head.x + 26} ${head.y}`}
                fill="none"
                stroke={hue}
                strokeWidth={2.4}
                strokeLinecap="round"
              />
            </g>
          )}
          {state === 'done' && (
            <circle data-complete cx={head.x} cy={head.y} r={25} fill="none" stroke={hue} strokeWidth={2} />
          )}
          <SignBadgeSvg sign={sign} x={head.x + 20} y={head.y - 15} surface={GLASS_INK} />
          {leads && (
            <g data-lead color="var(--fx-gold)">
              <circle
                cx={head.x - 20}
                cy={head.y - 15}
                r={9}
                fill={GLASS_INK}
                stroke="var(--fx-gold)"
                strokeWidth={1.2}
              />
              <Crown x={head.x - 26} y={head.y - 21} width={12} height={12} />
            </g>
          )}
          {huddled && (
            <g data-together color="var(--fx-cyan)">
              <circle
                cx={head.x + 20}
                cy={head.y + 13}
                r={8}
                fill={GLASS_INK}
                stroke="var(--fx-cyan)"
                strokeWidth={1}
              />
              <Users x={head.x + 15} y={head.y + 8} width={10} height={10} />
            </g>
          )}
        </g>
        <text
          x={at.x}
          y={at.y + 25}
          textAnchor="middle"
          fontSize={15}
          fontWeight={600}
          fill="var(--fx-ink)"
          className="fx-text-halo pointer-events-none"
        >
          {clip(person.name, 13)}
        </text>
        {plan.length > 0 && (
          <EnergyBar
            at={{ x: at.x, y: at.y + 32 }}
            done={done}
            total={plan.length}
            live={plan.some((item) => item.status === 'in_progress')}
          />
        )}
      </g>
    </PersonHover>
  );
}

/** A free spot at the front of a department's pad, glowing like a place to build: hire someone into it. */
function HireSpot({ zone, dim, onHire }: { zone: DepartmentZone; dim: boolean; onHire: MapProps['onHire'] }) {
  const { t } = useTranslation();
  const color = DEPARTMENT_HEX[zone.department.color];
  const at = zone.hire;
  const hire = () => onHire(zone.department.id);
  return (
    // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; a focusable group with key handling is the accessible equivalent.
    <g
      role="button"
      tabIndex={0}
      aria-label={`${t('floor.hire')}: ${zone.department.name}`}
      onClick={hire}
      onKeyDown={activate(hire)}
      data-dim={dim ? '' : undefined}
      className="fx-hire cursor-pointer outline-none"
    >
      <ellipse cx={at.x} cy={at.y} rx={34} ry={34 * TILT} fill={color} fillOpacity={0.1} className="fx-hire-glow" />
      <ellipse cx={at.x} cy={at.y} rx={26} ry={26 * TILT} fill="none" stroke={color} strokeOpacity={0.8} />
      <path
        d={`M${at.x - 9} ${at.y - HEAD}h18M${at.x} ${at.y - HEAD - 9}v18`}
        stroke={color}
        strokeWidth={2.6}
        strokeLinecap="round"
      />
      <text
        x={at.x}
        y={at.y + 25}
        textAnchor="middle"
        fontSize={12}
        letterSpacing={2}
        fill={readable(color)}
        className="fx-text-halo font-mono uppercase"
      >
        {t('floor.hire')}
      </text>
    </g>
  );
}

type ZoneProps = Pick<
  MapProps,
  'huddled' | 'kin' | 'selected' | 'hot' | 'flowing' | 'onPerson' | 'onFocusPerson' | 'onHot'
>;

/** The units on a pad, back to front. */
function Crew({
  units,
  color,
  dim,
  lit,
  ...props
}: ZoneProps & { units: readonly Unit[]; color: string; dim: boolean; lit: boolean }) {
  return units.map((unit) => (
    <UnitMark
      key={unit.person.id}
      unit={unit}
      color={color}
      dim={dim}
      lit={lit}
      selected={unit.person.id === props.selected}
      kin={props.kin.has(unit.person.id)}
      huddled={props.huddled.has(unit.person.id)}
      onPerson={props.onPerson}
      onFocusPerson={props.onFocusPerson}
      onHot={props.onHot}
    />
  ));
}

/** A department's pad: its building and name at the back, its people in front, a spot to hire into. */
function DepartmentPad({ zone, onHire, ...props }: ZoneProps & { zone: DepartmentZone; onHire: MapProps['onHire'] }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { department } = zone;
  const color = DEPARTMENT_HEX[department.color];
  const dim = props.hot !== undefined && props.hot !== department.id;
  const lit = props.hot === department.id;
  const live = zone.units.some((unit) => signStateOf(nameCard(snapshot, unit.person)) === 'work');
  return (
    // biome-ignore lint/a11y/useSemanticElements: an inner <svg> names the department for screen readers; SVG has no <fieldset>.
    <svg role="group" aria-label={department.name} overflow="visible">
      <g
        data-zone={department.id}
        data-dim={dim ? '' : undefined}
        data-lit={lit ? '' : undefined}
        className="fx-zone"
        onPointerEnter={() => props.onHot(department.id)}
        onPointerLeave={() => props.onHot(undefined)}
      >
        <Pad box={zone.box} color={color} />
        <Building at={zone.building} shape={zone.shape} color={color} live={live} flowing={props.flowing} />
        <Banner
          at={buildingTop(zone.building, zone.shape)}
          text={`${clip(department.name, 22)} · ${t('future.people', { count: zone.units.length })}`}
          color={color}
        />
        <HireSpot zone={zone} dim={dim} onHire={onHire} />
        <Crew units={zone.units} color={color} dim={dim} lit={lit} {...props} />
      </g>
    </svg>
  );
}

/** The lounge's pad: frosted grey glass with its name floating at the back, whoever has no work standing on it. */
function LoungePad({ zone, ...props }: ZoneProps & { zone: LoungeZone }) {
  const { t } = useTranslation();
  const dim = props.hot !== undefined;
  const { building: at } = zone;
  return (
    // biome-ignore lint/a11y/useSemanticElements: an inner <svg> names the lounge for screen readers; SVG has no <fieldset>.
    <svg role="group" aria-label={t('floor.lounge')} overflow="visible">
      <g data-zone="lounge" data-dim={dim ? '' : undefined} className="fx-zone">
        <Pad box={zone.box} color={LOUNGE_HUE} />
        <g aria-hidden className="pointer-events-none">
          <ellipse cx={at.x} cy={at.y + 8} rx={90} ry={90 * TILT} fill={LOUNGE_HUE} fillOpacity={0.12} />
          <text
            x={at.x}
            y={at.y}
            textAnchor="middle"
            fontSize={13}
            letterSpacing={5}
            fontWeight={500}
            fill="var(--fx-ink)"
            className="fx-text-glow font-mono uppercase"
          >
            {t('floor.lounge')}
          </text>
          <text
            x={at.x}
            y={at.y + 18}
            textAnchor="middle"
            fontSize={11}
            fill="var(--fx-ink-soft)"
            className="font-mono"
          >
            {zone.units.length > 0 ? t('floor.counts.idle', { count: zone.units.length }) : t('floor.loungeEmpty')}
          </text>
        </g>
        <Crew units={zone.units} color={LOUNGE_HUE} dim={dim} lit={false} {...props} />
      </g>
    </svg>
  );
}

/** The gradients, filters and clips the base is drawn with. */
function Defs() {
  return (
    <defs>
      <linearGradient id="fx-pad" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stopColor="#ffffff" stopOpacity={0.16} />
        <stop offset="0.5" stopColor="var(--fx-cyan)" stopOpacity={0.06} />
        <stop offset="1" stopColor="#ffffff" stopOpacity={0.1} />
      </linearGradient>
      <linearGradient id="fx-side" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--fx-side-top)" stopOpacity={0.9} />
        <stop offset="1" stopColor="var(--fx-side-bottom)" stopOpacity={0.95} />
      </linearGradient>
      <linearGradient id="fx-face" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" stopOpacity={0.28} />
        <stop offset="0.6" stopColor="#ffffff" stopOpacity={0.04} />
        <stop offset="1" stopColor="#ffffff" stopOpacity={0.1} />
      </linearGradient>
      <linearGradient id="fx-spec" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" stopOpacity={0.42} />
        <stop offset="0.5" stopColor="#ffffff" stopOpacity={0.04} />
        <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
      </linearGradient>
      <radialGradient id="fx-token" cx="50%" cy="35%" r="70%">
        <stop offset="0" stopColor="var(--fx-token-top)" stopOpacity={0.9} />
        <stop offset="1" stopColor="var(--fx-token-bottom)" stopOpacity={0.95} />
      </radialGradient>
      {Object.entries(SIGN_HUE).map(([state, hue]) => (
        <linearGradient key={state} id={`fx-beam-${state}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={hue} stopOpacity={0.85} />
          <stop offset="1" stopColor={hue} stopOpacity={0.1} />
        </linearGradient>
      ))}
      <filter id="fx-bloom" x="-20%" y="-50%" width="140%" height="200%">
        <feGaussianBlur stdDeviation="3" />
      </filter>
      <filter id="fx-haze" x="-30%" y="-60%" width="160%" height="220%">
        <feGaussianBlur stdDeviation="12" />
      </filter>
      <pattern id="fx-tiles" width="36" height="31.18" patternUnits="userSpaceOnUse">
        <path
          d="M9 0h18l9 15.59-9 15.59H9L0 15.59z"
          fill="none"
          stroke="var(--fx-line)"
          strokeOpacity={0.07}
          strokeWidth={1}
        />
      </pattern>
      <clipPath id="fx-round" clipPathUnits="objectBoundingBox">
        <circle cx="0.5" cy="0.5" r="0.5" />
      </clipPath>
    </defs>
  );
}

/**
 * The base's drawing: a pad per department with its building and people, and the lounge's pad. No lines run between
 * people; who works with whom shows on the people themselves. A floor too big for the drawing is drawn smaller around
 * its middle.
 */
export function FutureMap({ layout, onHire, ...props }: MapProps) {
  const { scale } = layout;
  return (
    <>
      <Defs />
      <g transform={`translate(${CENTER.x * (1 - scale)} ${CENTER.y * (1 - scale)}) scale(${scale})`}>
        {layout.zones.map((zone) =>
          zone.kind === 'department' ? (
            <DepartmentPad key={zone.department.id} zone={zone} onHire={onHire} {...props} />
          ) : (
            <LoungePad key="lounge" zone={zone} {...props} />
          ),
        )}
      </g>
    </>
  );
}
