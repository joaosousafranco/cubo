import type { TFunction } from 'i18next';
import {
  Archive,
  BookOpen,
  Check,
  Coffee,
  Eye,
  Globe,
  Hand,
  Hourglass,
  Keyboard,
  LoaderCircle,
  type LucideIcon,
  Pause,
  Radar,
  SquareTerminal,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { SignState, WorkSign, WorkSignKind } from '../../../domain/models/WorkSign';
import { cn } from '../../components/primitives/utils';

/**
 * The icon each sign wears, in every look of the floor: what someone at work is doing (typing, reading, running a
 * command, in a browser), or else where they stand (a spinner at work, a raised hand, an eye on work to review, a tick
 * once delivered, a cross, an hourglass in the queue, a pause, a box once a part closed without an ending, a cup without
 * work).
 */
export const SIGN_ICON: Readonly<Record<WorkSignKind, LucideIcon>> = {
  typing: Keyboard,
  reading: BookOpen,
  running: SquareTerminal,
  browsing: Globe,
  watching: Radar,
  working: LoaderCircle,
  needsYou: Hand,
  readyForReview: Eye,
  delivered: Check,
  failed: X,
  queued: Hourglass,
  stopped: Pause,
  closed: Archive,
  noTask: Coffee,
};

/** Each state's colour, in every look and theme; never alone: each also has its own icon and words. */
export const SIGN_HUE: Readonly<Record<SignState, string>> = {
  working: 'var(--sign-work)',
  needsYou: 'var(--sign-hand)',
  readyForReview: 'var(--sign-done)',
  delivered: 'var(--sign-done)',
  failed: 'var(--sign-failed)',
  queued: 'var(--sign-quiet)',
  stopped: 'var(--sign-quiet)',
  closed: 'var(--sign-free)',
  noTask: 'var(--sign-free)',
};

/** The states whose badge is filled with their colour: work that is done, waiting for review or delivered. */
const FILLED = new Set<SignState>(['readyForReview', 'delivered']);

/**
 * What a sign says in words, as every view says it: the state, then what more its task says ("with Rui +1", "a question"),
 * if anything. What someone at work is doing shows in the icon only.
 */
export function signLabel(t: TFunction, sign: WorkSign, more?: string): string {
  const state = t(`state.${sign.state}`);
  return more ? `${state} · ${more}` : state;
}

/** The colours of a badge: a ring and icon in the state's hue on the surface, or, once done, filled with it. */
const inks = (sign: WorkSign, surface: string) => {
  const hue = SIGN_HUE[sign.state];
  return FILLED.has(sign.state)
    ? { fill: hue, ink: surface, hue }
    : { fill: surface, ink: hue, hue };
};

/**
 * A sign in a drawing: a round badge centred at (x, y), named in words and with a tooltip. `surface` is what it sits
 * on, so it reads on the drawing's own ground in either theme.
 */
export function SignBadgeSvg({
  sign,
  more,
  x,
  y,
  surface,
}: {
  sign: WorkSign;
  /** What more its task says after the state, from `moreText`. */
  more?: string;
  x: number;
  y: number;
  surface: string;
}) {
  const { t } = useTranslation();
  const label = signLabel(t, sign, more);
  const Icon = SIGN_ICON[sign.kind];
  const { fill, ink, hue } = inks(sign, surface);
  return (
    // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: an SVG <g> is not interactive; role="img" names the sign as one picture.
    <g role="img" aria-label={label} data-sign={sign.state} data-sign-kind={sign.kind} color={ink}>
      <title>{label}</title>
      <circle cx={x} cy={y} r={10} fill={fill} stroke={hue} strokeWidth={1.4} />
      <Icon x={x - 6.5} y={y - 6.5} width={13} height={13} strokeWidth={2.6} aria-hidden />
    </g>
  );
}

/** A sign beside a portrait on a card: a round badge, named in words and with a tooltip. */
export function SignBadge({
  sign,
  more,
  className,
}: {
  sign: WorkSign;
  /** What more its task says after the state, from `moreText`. */
  more?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const label = signLabel(t, sign, more);
  const Icon = SIGN_ICON[sign.kind];
  const { fill, ink, hue } = inks(sign, 'var(--card)');
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-sign={sign.state}
      data-sign-kind={sign.kind}
      className={cn(
        'inline-flex size-5 items-center justify-center rounded-full border-[1.5px] shadow-xs',
        className,
      )}
      style={{ background: fill, borderColor: hue, color: ink }}
    >
      <Icon className="size-3" strokeWidth={2.6} aria-hidden />
    </span>
  );
}

/** Where a sign's state stands, in words on a pill tinted by its colour; a pill at work has a beating dot. */
export function SignPill({ sign, className }: { sign: WorkSign; className?: string }) {
  const { t } = useTranslation();
  const hue = SIGN_HUE[sign.state];
  return (
    <span
      data-pill={sign.state}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium text-foreground',
        className,
      )}
      style={{ background: `color-mix(in oklab, ${hue} 16%, transparent)` }}
    >
      <i
        className={cn(
          'size-1.5 rounded-full',
          sign.state === 'working' && 'motion-safe:animate-pulse',
        )}
        style={{ background: hue }}
        aria-hidden
      />
      {t(`state.${sign.state}`)}
    </span>
  );
}
