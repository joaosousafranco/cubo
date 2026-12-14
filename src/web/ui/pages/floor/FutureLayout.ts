import type { DepartmentView, StaffMemberView } from '#shared/contract/OfficeSnapshot';

import type { DepartmentGroup } from '../../../domain/models/Selectors';

/** The base's drawing size; a floor too big for it is drawn smaller. */
export const VIEW = { width: 1440, height: 900 } as const;

/** The drawing's middle, where the base is centred. */
export const CENTER = { x: 720, y: 450 } as const;

/** How flat the ground looks from the camera above it: a circle on the ground is this much as tall as it is wide. */
export const TILT = 0.42;

/** The ground a person stands on, side to side and front to back; in the lounge, where nobody has a light column, rows sit closer. */
export const SLOT = { width: 124, depth: 150, lounge: 108 } as const;

/** The depth of a department's pad behind its first row, where its building stands; the lounge needs less. */
export const BACK = { department: 160, lounge: 120 } as const;

/** The pad's margin in front of its last row, for names and bars, and at either side. */
export const FRONT = 62;
export const SIDE = 22;

/** The space between pads, side to side and front to back. */
export const GAP = { x: 56, y: 96 } as const;

/** The widest a row of pads gets before the next one starts behind it. */
export const MAX_ROW = 1360;

/** The space kept clear around the base inside the drawing. */
export const MARGIN = 24;

/** How far above a person's feet their task's light column reaches. */
export const LIFT = 84;

/** How many building shapes there are; departments take them in turn, so neighbours look different. */
export const SHAPES = 3;

export type Point = { readonly x: number; readonly y: number };

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** A person standing on a pad, by where their feet are. */
export type Unit = {
  readonly person: StaffMemberView;
  readonly at: Point;
  /** Their place in the order the base brings people in. */
  readonly order: number;
};

/** A department's pad: its building at the back, a person per spot in rows in front, and a free spot to hire into. */
export type DepartmentZone = {
  readonly kind: 'department';
  readonly department: DepartmentView;
  readonly box: Box;
  /** Where its building stands, and which of the shapes it has. */
  readonly building: Point;
  readonly shape: number;
  readonly units: readonly Unit[];
  readonly hire: Point;
};

/** The lounge's pad: its sign at the back and whoever has no work in rows in front. */
export type LoungeZone = {
  readonly kind: 'lounge';
  readonly box: Box;
  readonly building: Point;
  readonly units: readonly Unit[];
};

export type Zone = DepartmentZone | LoungeZone;

export type FutureLayout = {
  readonly zones: readonly Zone[];
  /** How much smaller than life the base is drawn so that it fits: one when it fits as it is. */
  readonly scale: number;
};

const round = (value: number) => Math.round(value * 100) / 100;

/** A pad's shape on the ground: a rectangle with its corners cut, seen from above at an angle. */
export function padPoints(box: Box, cut = 22): string {
  const { x, y, width, height } = box;
  const c = Math.min(cut, width / 4);
  const d = round(c * TILT * 1.6);
  return [
    [x + c, y],
    [x + width - c, y],
    [x + width, y + d],
    [x + width, y + height - d],
    [x + width - c, y + height],
    [x + c, y + height],
    [x, y + height - d],
    [x, y + d],
  ]
    .map(([px, py]) => `${round(px!)},${round(py!)}`)
    .join(' ');
}

/** A hexagon lying on the ground, `r` wide each way from `at`, lifted `z` above it. */
export function groundHex(at: Point, r: number, z = 0): Point[] {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (index * Math.PI) / 3;
    return { x: round(at.x + r * Math.cos(angle)), y: round(at.y + r * Math.sin(angle) * TILT - z) };
  });
}

/** Points as an SVG list. */
export const pointList = (points: readonly Point[]) => points.map((point) => `${point.x},${point.y}`).join(' ');

/**
 * A prism standing on a hexagon of the ground: the faces turned to the camera (the lower half of its sides) and its top.
 * Each face is listed corner by corner, ready to draw back to front.
 */
export function prism(at: Point, r: number, height: number): { sides: Point[][]; top: Point[] } {
  const base = groundHex(at, r);
  const top = groundHex(at, r, height);
  const sides = [0, 1, 2].map((index) => [base[index]!, base[index + 1]!, top[index + 1]!, top[index]!]);
  return { sides, top };
}

/** A building's parts for its shape: the prisms it is made of, back to front. */
export function buildingParts(at: Point, shape: number): { at: Point; r: number; height: number }[] {
  switch (shape % SHAPES) {
    case 1:
      return [
        { at, r: 52, height: 30 },
        { at: { x: at.x, y: at.y - 30 }, r: 30, height: 58 },
      ];
    case 2:
      return [
        { at: { x: at.x - 32, y: at.y }, r: 18, height: 98 },
        { at: { x: at.x + 32, y: at.y }, r: 18, height: 98 },
        { at: { x: at.x, y: at.y + 6 }, r: 28, height: 22 },
      ];
    default:
      return [{ at, r: 40, height: 88 }];
  }
}

/** The top of a building, where its light rises from. */
export function buildingTop(at: Point, shape: number): Point {
  const parts = buildingParts(at, shape);
  const tallest = Math.min(...parts.map((part) => part.at.y - part.height));
  return { x: at.x, y: tallest };
}

type Plan = { width: number; height: number; place: (x: number, y: number, order: number) => Zone };

/** Spots in rows `depth` apart: as many across as fit `columns`, in order from the back left. */
function spots(count: number, columns: number, depth: number, back: number, x: number, y: number): Point[] {
  return Array.from({ length: count }, (_, index) => ({
    x: x + SIDE + SLOT.width * ((index % columns) + 0.5),
    y: y + back + depth * Math.floor(index / columns),
  }));
}

function departmentPlan(department: DepartmentView, crew: readonly StaffMemberView[], shape: number): Plan {
  const columns = Math.min(3, Math.max(2, crew.length + 1));
  const rows = Math.ceil((crew.length + 1) / columns);
  const width = SIDE * 2 + columns * SLOT.width;
  const height = BACK.department + (rows - 1) * SLOT.depth + FRONT;
  return {
    width,
    height,
    place: (x, y, order) => {
      const seats = spots(crew.length + 1, columns, SLOT.depth, BACK.department, x, y);
      return {
        kind: 'department',
        department,
        box: { x, y, width, height },
        building: { x: x + width / 2, y: y + 62 },
        shape,
        units: crew.map((person, index) => ({ person, at: seats[index]!, order: order + index })),
        hire: seats[crew.length]!,
      };
    },
  };
}

function loungePlan(people: readonly StaffMemberView[]): Plan {
  const columns = Math.min(4, Math.max(2, people.length));
  const rows = Math.max(1, Math.ceil(people.length / columns));
  const width = SIDE * 2 + columns * SLOT.width;
  const height = BACK.lounge + (rows - 1) * SLOT.lounge + FRONT;
  return {
    width,
    height,
    place: (x, y, order) => {
      const seats = spots(people.length, columns, SLOT.lounge, BACK.lounge, x, y);
      return {
        kind: 'lounge',
        box: { x, y, width, height },
        building: { x: x + width / 2, y: y + 32 },
        units: people.map((person, index) => ({ person, at: seats[index]!, order: order + index })),
      };
    },
  };
}

/**
 * The floor as a base seen from above at an angle: a pad per department with its building at the back and its people in
 * rows in front, a free spot to hire into, and the lounge's pad for whoever has no work. Pads go side by side in rows,
 * each row centred, the whole base centred in the drawing and drawn smaller when it would not fit.
 */
export function layoutFuture(groups: readonly DepartmentGroup[], lounge: readonly StaffMemberView[]): FutureLayout {
  const away = new Set(lounge.map((person) => person.id));
  const plans = [
    ...groups.map(({ department, staff }, index) =>
      departmentPlan(
        department,
        staff.filter((person) => !away.has(person.id)),
        index,
      ),
    ),
    loungePlan(lounge),
  ];
  const rows: Plan[][] = [];
  for (const plan of plans) {
    const row = rows.at(-1);
    const width = row ? row.reduce((sum, each) => sum + each.width + GAP.x, 0) + plan.width : Infinity;
    if (row && width <= MAX_ROW) row.push(plan);
    else rows.push([plan]);
  }
  const widthOf = (row: readonly Plan[]) => row.reduce((sum, plan) => sum + plan.width, 0) + (row.length - 1) * GAP.x;
  const depthOf = (row: readonly Plan[]) => Math.max(...row.map((plan) => plan.height));
  const width = Math.max(...rows.map(widthOf));
  const height = rows.reduce((sum, row) => sum + depthOf(row), 0) + (rows.length - 1) * GAP.y;
  let y = CENTER.y - height / 2;
  let order = 0;
  const zones = rows.flatMap((row) => {
    let x = CENTER.x - widthOf(row) / 2;
    const placed = row.map((plan) => {
      const zone = plan.place(x, y, order);
      x += plan.width + GAP.x;
      order += zone.units.length;
      return zone;
    });
    y += depthOf(row) + GAP.y;
    return placed;
  });
  const scale = Math.min(1, (VIEW.width - MARGIN * 2) / width, (VIEW.height - MARGIN * 2) / height);
  return { zones, scale: round(scale) };
}

/** Where a point of the base ends up once the base is drawn `scale` times its size around the drawing's middle. */
export function scaled(at: Point, scale: number): Point {
  return { x: round(CENTER.x + (at.x - CENTER.x) * scale), y: round(CENTER.y + (at.y - CENTER.y) * scale) };
}
