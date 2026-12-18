/** A bubble's box on screen, from the point its tail starts. */
export type BubbleBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** Where a bubble may move to keep clear of the others, in order of preference: up first, then aside. */
export const BUBBLE_SHIFTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -12],
  [0, -24],
  [-36, 0],
  [36, 0],
  [-36, -12],
  [36, -12],
  [0, -36],
  [-64, -8],
  [64, -8],
  [0, -48],
];

const overlaps = (a: BubbleBox, b: BubbleBox) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A box moved by a shift. */
export const moved = (box: BubbleBox, [dx, dy]: readonly [number, number]): BubbleBox => ({
  ...box,
  x: box.x + dx,
  y: box.y + dy,
});

type Shift = readonly [number, number];

/** Where a name card may move to keep clear of the others and of faces, in order of preference: down first, then aside. */
export const CARD_SHIFTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 32],
  [-60, 16],
  [60, 16],
  [0, 64],
  [-60, 48],
  [60, 48],
  [-120, 0],
  [120, 0],
  [0, 96],
  [-120, 32],
  [120, 32],
];

/**
 * Each bubble with how far it moves so that none covers another, nor a box that stays put (a name card, a "+ Hire", a
 * face): each takes the first of `shifts` that clears those and the bubbles placed before it, or stays where it is when
 * none does. Their tails still point at their people.
 */
export function placeAll<T extends { readonly box: BubbleBox }>(
  bubbles: readonly T[],
  labels: readonly BubbleBox[] = [],
  shifts: readonly Shift[] = BUBBLE_SHIFTS,
): (T & { readonly shift: Shift })[] {
  const placed: BubbleBox[] = [...labels];
  return bubbles.map((bubble) => {
    const shift: Shift = shifts.find(
      (each) => !placed.some((other) => overlaps(moved(bubble.box, each), other)),
    ) ?? [0, 0];
    placed.push(moved(bubble.box, shift));
    return { ...bubble, shift };
  });
}

/** How far each box moves so that none covers another. */
export function placeBubbles(boxes: readonly BubbleBox[]): Shift[] {
  return placeAll(boxes.map((box) => ({ box }))).map((each) => each.shift);
}
