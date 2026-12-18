import type { Look } from '@cubo/contract/kernel/Look';

import { cn } from '../primitives/utils';

/** Lightest to darkest; the first five are the people of the hire list's. */
const SKIN = ['#ffe0bd', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5e3c28'];
/** Dark brown, black, brown, auburn, blond, grey, as the hire list names them; then red and ink blue. */
const HAIR = [
  '#2b1d14',
  '#1b1b1b',
  '#6b3e1f',
  '#a0522d',
  '#d4a017',
  '#b9b9b9',
  '#b4413a',
  '#3d4f7a',
];
const SHIRT = [
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#ea580c',
  '#16a34a',
  '#475569',
  '#ca8a04',
];

const SHORT = 'M19 27c0-9 6-14 13-14s13 5 13 14c-3-5-7-7-13-7s-10 2-13 7z';

/** Hair drawn over the head (cx 32, cy 27, r 13): short, long, curly, bun, bob, and short with a beard. */
const HAIR_STYLES = [
  SHORT,
  'M19 27c0-10 6-15 13-15 9 0 14 6 13 16l-2-1c0-5-3-9-11-9-6 0-10 3-11 9z M44 26c3 6 3 14 0 19-1-6-1-13 0-19z M20 26c-3 6-3 14 0 19 1-6 1-13 0-19z',
  'M18 28a4 4 0 0 1 2-7 5 5 0 0 1 5-6 5 5 0 0 1 7-3 5 5 0 0 1 7 3 5 5 0 0 1 5 6 4 4 0 0 1 2 7c-3-4-7-6-14-6s-11 2-14 6z',
  `${SHORT} M26 13a6 5 0 1 1 12 0 6 5 0 1 1-12 0z`,
  'M17 36c-2-15 4-24 15-24s17 9 15 24h-4c0-6-1-12-4-15-4 2-10 2-14 0-3 3-4 9-4 15z',
  SHORT,
];

/** The beard of the last style, under the eyes and mouth. */
const BEARD = 'M20 30c0 8 5 12 12 12s12-4 12-12c-2 3-4 4-6 4-2-2-10-2-12 0-2 0-4-1-6-4z';
const BEARDED = 5;

export type AvatarProps = {
  readonly look: Look;
  readonly name: string;
  readonly size?: number;
  readonly className?: string;
};

/** A person's face: their own skin, hair, shirt and accessory, drawn for this office. */
export function Avatar({ look, name, size = 40, className }: AvatarProps) {
  const skin = SKIN[look.skin % SKIN.length];
  const hair = HAIR[look.hair % HAIR.length];
  const shirt = SHIRT[look.shirt % SHIRT.length];
  return (
    <svg
      role="img"
      aria-label={name}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('shrink-0 rounded-full bg-accent', className)}
    >
      <title>{name}</title>
      <path d="M10 64c1-13 10-20 22-20s21 7 22 20z" fill={shirt} />
      <path d="M27 40h10v7c-2 2-8 2-10 0z" fill={skin} />
      <circle cx="32" cy="27" r="13" fill={skin} />
      {look.hairStyle % HAIR_STYLES.length === BEARDED ? (
        <path data-hair="beard" d={BEARD} fill={hair} />
      ) : null}
      <circle cx="27.5" cy="28" r="1.4" fill="#1f2937" />
      <circle cx="36.5" cy="28" r="1.4" fill="#1f2937" />
      <path
        d="M28.5 33.5c2 1.6 5 1.6 7 0"
        stroke="#1f2937"
        strokeWidth="1.3"
        fill="none"
        strokeLinecap="round"
      />
      <path d={HAIR_STYLES[look.hairStyle % HAIR_STYLES.length]} fill={hair} />
      <Accessory kind={look.accessory} />
    </svg>
  );
}

function Accessory({ kind }: { kind: number }) {
  switch (kind % 4) {
    case 1:
      return (
        <g data-accessory="glasses" stroke="#111827" strokeWidth="1.3" fill="none">
          <circle cx="27.5" cy="28" r="3.6" />
          <circle cx="36.5" cy="28" r="3.6" />
          <path d="M31.1 28h1.8" />
        </g>
      );
    case 2:
      return (
        <g data-accessory="headset" fill="#111827">
          <path d="M18 28a14 14 0 0 1 28 0" stroke="#111827" strokeWidth="2.2" fill="none" />
          <rect x="15.5" y="25" width="5" height="8" rx="2" />
          <rect x="43.5" y="25" width="5" height="8" rx="2" />
        </g>
      );
    case 3:
      return <circle data-accessory="earring" cx="19.5" cy="32" r="1.5" fill="#facc15" />;
    default:
      return null;
  }
}
