import { LOOK_RANGES, type Look } from './Look';

const LOOK_PARTS = [
  'skin',
  'hair',
  'hairStyle',
  'shirt',
  'accessory',
] as const satisfies readonly (keyof typeof LOOK_RANGES)[];

/** A person's look on the floor: drawn from a seed, and checked to be one the floor can draw. */
export class Looks {
  lookFromSeed(seed: string): Look {
    let hash = this.hashOf(seed);
    const next = (range: number): number => {
      hash = Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0;
      hash = Math.imul(hash ^ (hash >>> 13), 3266489909) >>> 0;
      return hash % range;
    };
    return {
      skin: next(LOOK_RANGES.skin),
      hair: next(LOOK_RANGES.hair),
      hairStyle: next(LOOK_RANGES.hairStyle),
      shirt: next(LOOK_RANGES.shirt),
      accessory: next(LOOK_RANGES.accessory),
    };
  }

  isValidLook(look: Look): boolean {
    return LOOK_PARTS.every(
      (key) => Number.isInteger(look[key]) && look[key] >= 0 && look[key] < LOOK_RANGES[key],
    );
  }

  private hashOf(text: string): number {
    let hash = 2166136261;
    for (const char of text) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    }
    return hash;
  }
}
