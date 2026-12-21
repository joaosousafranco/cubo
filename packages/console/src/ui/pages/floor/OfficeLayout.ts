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

/** The open floor everything stands on, in tiles: its back corner and size. */
export type Plate = Point & { readonly width: number; readonly depth: number };

export type OfficeLayout = {
  readonly rooms: readonly Room[];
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

/**
 * Lays the departments out on one open floor: a zone each, with benches of desks, a desk for each person at work and a
 * free one to hire into. Everyone sits at a desk of their department, with work or without.
 */
export function layoutOffice(groups: readonly DepartmentGroup[]): OfficeLayout {
  const sized = groups.map(({ department, staff }) => {
    const slots = staff.length + 1;
    const columns = Math.min(DESK_COLUMNS, slots);
    const rows = Math.ceil(slots / DESK_COLUMNS);
    return {
      department,
      staff,
      columns,
      width: round(columns * DESK_PITCH + 1),
      depth: round(rows * BENCH_PITCH + 0.2),
    };
  });

  const rooms: Room[] = [];
  let rowY = 0;
  for (let start = 0; start < sized.length; start += ROOMS_PER_ROW) {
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
    const rowDepth = Math.max(0, ...row.map((room) => room.depth));
    rowY = round(rowY + rowDepth + CORRIDOR);
  }

  const plate = plateOf(rooms);
  return { rooms, plate, bounds: boundsOf(plate) };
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
