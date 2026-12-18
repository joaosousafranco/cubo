import type { DepartmentView, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import type { DepartmentGroup } from '../../../domain/models/OfficeSelectors';

export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

const DESK_COLUMNS = 3;
/** How far apart desks stand on a bench (side by side) and benches stand (one behind the other), in tiles. */
const DESK_PITCH = 2.4;
const BENCH_PITCH = 3.4;
/** A desk's top, from its back corner: nearly as wide as its place on the bench, and most of a tile deep. */
export const DESK_SIZE = { width: 2.2, depth: 0.7 } as const;
/** From a zone's corner to its first desk: room for the chair behind it. */
const ZONE_INSET = { x: 0.5, y: 0.9 } as const;
/** How high a seated person's feet are above the floor, in pixels. */
const SEAT_HEIGHT = 14;
const ROOMS_PER_ROW = 3;
/** The walkway between zones, where planters stand. */
export const CORRIDOR = 1.2;
/** How far the floor runs past the zones on every side. */
export const PLATE_MARGIN = 0.6;

/** A desk on a bench, by the back corner of its top; whoever works at it sits behind it, facing the room. */
export type Desk = { readonly x: number; readonly y: number; readonly person?: StaffMemberView };

/** Where the person at a desk sits: on the chair behind its middle. */
export function seatOf(desk: Pick<Desk, 'x' | 'y'>): Point {
  const at = project(desk.x + 0.75, desk.y - 0.15);
  return { x: at.x, y: at.y - SEAT_HEIGHT };
}

/** Where a desk's name card goes: on the floor in front of it. */
export function cardPointOf(desk: Pick<Desk, 'x' | 'y'>): Point {
  return project(desk.x + 0.95, desk.y + DESK_SIZE.depth + 0.25);
}

export type Room = {
  readonly department: DepartmentView;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly desks: readonly Desk[];
};

export type Point = { readonly x: number; readonly y: number };

/** What a person does in the lounge: sit on the sofa or a bean bag, play ping-pong or the arcade, or stand and chat. */
export type LoungeActivity = 'sofa' | 'paddle' | 'beanbag' | 'arcade' | 'chat';

export type LoungeSpot = Point & {
  readonly person: StaffMemberView;
  readonly activity: LoungeActivity;
  /** Whether they face the other way, as the second player at a table does. */
  readonly mirror: boolean;
};

/** The room where people without work wait: after the departments, a room wide, or the floor's width on a row of its own. */
export type Lounge = Point & {
  readonly width: number;
  readonly depth: number;
  readonly spots: readonly LoungeSpot[];
};

/** The open floor everything stands on, in tiles: its back corner and size. */
export type Plate = Point & { readonly width: number; readonly depth: number };

export type OfficeLayout = {
  readonly rooms: readonly Room[];
  readonly lounge: Lounge | null;
  readonly plate: Plate;
  readonly bounds: {
    readonly minX: number;
    readonly minY: number;
    readonly width: number;
    readonly height: number;
  };
};

/** Tile coordinates to screen coordinates on the isometric floor. */
export function project(x: number, y: number): Point {
  return { x: ((x - y) * TILE_WIDTH) / 2, y: ((x + y) * TILE_HEIGHT) / 2 };
}

/** A tile measure to a tenth, so sums of pitches stay exact. */
const round = (value: number) => Math.round(value * 10) / 10;

const LOUNGE_WIDTH = 8;
const LOUNGE_DEPTH = 5;
/**
 * Where the first people in the lounge go, from its back corner, far enough apart for each name card to fit under its
 * person; whoever comes after them stands and chats in rows at the front, which deepen the lounge.
 */
const LOUNGE_PLACES: readonly (Point & { activity: LoungeActivity; mirror?: boolean })[] = [
  { x: 1.2, y: 1.3, activity: 'sofa' },
  { x: 3.4, y: 1.3, activity: 'sofa' },
  { x: 5.0, y: 2.0, activity: 'paddle' },
  { x: 7.3, y: 2.0, activity: 'paddle', mirror: true },
  { x: 5.3, y: 4.0, activity: 'beanbag' },
  { x: 7.4, y: 4.0, activity: 'beanbag' },
  { x: 7.1, y: 0.8, activity: 'arcade' },
];
/** How far apart people stand at the front: two tiles, so their name cards step clear of each other. */
const CHAT_STEP = { x: 2, y: 2 };

/** Where each person in the lounge goes, and how deep the lounge must be to hold them. */
export function loungeSpots(
  x: number,
  y: number,
  width: number,
  idle: readonly StaffMemberView[],
): { spots: LoungeSpot[]; depth: number } {
  const front = Math.max(1, Math.floor((width - 1) / CHAT_STEP.x));
  const standing = Math.max(0, idle.length - LOUNGE_PLACES.length);
  const rows = Math.ceil(standing / front);
  const depth = LOUNGE_DEPTH + rows * CHAT_STEP.y;
  const spots = idle.map((person, index) => {
    const place = LOUNGE_PLACES[index];
    if (place)
      return {
        x: x + place.x,
        y: y + place.y,
        person,
        activity: place.activity,
        mirror: place.mirror ?? false,
      };
    const k = index - LOUNGE_PLACES.length;
    return {
      x: round(x + 1 + (k % front) * CHAT_STEP.x),
      y: round(y + LOUNGE_DEPTH + 0.6 + Math.floor(k / front) * CHAT_STEP.y),
      person,
      activity: 'chat' as const,
      mirror: false,
    };
  });
  return { spots, depth };
}

/**
 * Lays the departments out on one open floor: a zone each, with benches of desks, a desk for each person at work and a
 * free one to hire into. Whoever has no work (the `idle`) leaves their desk for the lounge, the corner after the zones.
 */
export function layoutOffice(
  groups: readonly DepartmentGroup[],
  idle: readonly StaffMemberView[] = [],
): OfficeLayout {
  const away = new Set(idle.map((person) => person.id));
  const sized = groups.map(({ department, staff }) => {
    const working = staff.filter((person) => !away.has(person.id));
    const slots = working.length + 1;
    const columns = Math.min(DESK_COLUMNS, slots);
    const rows = Math.ceil(slots / DESK_COLUMNS);
    return {
      department,
      staff: working,
      columns,
      width: round(columns * DESK_PITCH + 1),
      depth: round(rows * BENCH_PITCH + 0.2),
    };
  });

  const rooms: Room[] = [];
  let lounge: Lounge | null = null;
  const loungeIndex = sized.length > 0 ? sized.length : -1;
  let rowY = 0;
  for (let start = 0; start <= loungeIndex || start < sized.length; start += ROOMS_PER_ROW) {
    const row = sized.slice(start, start + ROOMS_PER_ROW);
    let x = 0;
    for (const room of row) {
      const desks = [...room.staff, undefined].map((person, index) => ({
        x: round(x + ZONE_INSET.x + (index % room.columns) * DESK_PITCH),
        y: round(rowY + ZONE_INSET.y + Math.floor(index / room.columns) * BENCH_PITCH),
        ...(person ? { person } : {}),
      }));
      rooms.push({
        department: room.department,
        x,
        y: rowY,
        width: room.width,
        depth: room.depth,
        desks,
      });
      x = round(x + room.width + CORRIDOR);
    }
    let rowDepth = Math.max(0, ...row.map((room) => room.depth));
    if (loungeIndex >= start && loungeIndex < start + ROOMS_PER_ROW) {
      // Alone on its row, it takes the width of the rooms above it.
      const width = row.length === 0 ? Math.max(LOUNGE_WIDTH, widestRow(rooms)) : LOUNGE_WIDTH;
      const { spots, depth } = loungeSpots(x, rowY, width, idle);
      lounge = { x, y: rowY, width, depth: Math.max(depth, rowDepth), spots };
      rowDepth = lounge.depth;
    }
    rowY = round(rowY + rowDepth + CORRIDOR);
  }

  const plate = plateOf(lounge ? [...rooms, lounge] : rooms);
  return { rooms, lounge, plate, bounds: boundsOf(plate) };
}

function plateOf(areas: readonly (Point & { width: number; depth: number })[]): Plate {
  const width = Math.max(0, ...areas.map((area) => area.x + area.width));
  const depth = Math.max(0, ...areas.map((area) => area.y + area.depth));
  return {
    x: -PLATE_MARGIN,
    y: -PLATE_MARGIN,
    width: round(width + 2 * PLATE_MARGIN),
    depth: round(depth + 2 * PLATE_MARGIN),
  };
}

function widestRow(rooms: readonly Room[]): number {
  return Math.max(0, ...rooms.map((room) => room.x + room.width));
}

/** How tall the back walls stand, in pixels. */
export const WALL_HEIGHT = 92;

/** Room around the floor: beside it, over its walls (for the signs that hang there) and under it (for name cards). */
const MARGIN = { side: 32, top: WALL_HEIGHT + 28, bottom: 48 };

function boundsOf(plate: Plate): OfficeLayout['bounds'] {
  const corners = [
    project(plate.x, plate.y),
    project(plate.x + plate.width, plate.y),
    project(plate.x, plate.y + plate.depth),
    project(plate.x + plate.width, plate.y + plate.depth),
  ];
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const minX = Math.round(Math.min(...xs) - MARGIN.side);
  const minY = Math.round(Math.min(...ys) - MARGIN.top);
  return {
    minX,
    minY,
    width: Math.round(Math.max(...xs) + MARGIN.side) - minX,
    height: Math.round(Math.max(...ys) + MARGIN.bottom) - minY,
  };
}
