/** The most levels of a tool's input that are written out as they stand: real inputs hold a handful. */
export const MAX_NESTING = 64;

type Held = { readonly value: unknown; readonly depth: number };

/**
 * A value an agent sent, walked with a list of what is left, so that no depth of nesting can exhaust the stack or be
 * written out at a cost far beyond its size.
 */
export class NestedInput {
  constructor(private readonly value: unknown) {}

  /** Whether it holds more levels of lists and objects than are read. */
  tooDeep(): boolean {
    for (const { value, depth } of this.walk())
      if (depth >= MAX_NESTING && this.isHolder(value)) return true;
    return false;
  }

  /** The characters of its keys and of the values that hold no other. */
  length(): number {
    let length = 0;
    for (const { value } of this.walk()) {
      if (Array.isArray(value)) continue;
      if (this.isHolder(value)) for (const key of Object.keys(value)) length += key.length;
      else if (value !== null && value !== undefined) length += String(value).length;
    }
    return length;
  }

  /** Every value it holds, itself first, each with how many lists and objects are around it. */
  private *walk(): Generator<Held> {
    const left: Held[] = [{ value: this.value, depth: 0 }];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
      yield next;
      const { value, depth } = next;
      if (this.isHolder(value))
        for (const inner of Object.values(value)) left.push({ value: inner, depth: depth + 1 });
    }
  }

  private isHolder(value: unknown): value is object {
    return typeof value === 'object' && value !== null;
  }
}
