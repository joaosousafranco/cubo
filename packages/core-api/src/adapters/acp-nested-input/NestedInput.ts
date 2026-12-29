/** The most levels of a tool's input that are written out as they stand: real inputs hold a handful. */
export const MAX_NESTING = 64;
/** The most values of a tool's input, lists and objects among them, that are searched for the files it names. */
export const MAX_NAMED_VALUES = 10_000;

type Held = { readonly value: unknown; readonly depth: number; readonly key?: string };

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

  /**
   * What it gives under these keys, at any level of its lists and objects, one value or a list of them; never anything
   * read out of a text. Only its first `MAX_NAMED_VALUES` values are searched, down to `MAX_NESTING` levels.
   */
  under(keys: readonly string[]): readonly unknown[] {
    const found: unknown[] = [];
    let searched = 0;
    for (const { key, value, depth } of this.walk()) {
      searched += 1;
      if (searched > MAX_NAMED_VALUES) break;
      if (key !== undefined && depth <= MAX_NESTING && keys.includes(key))
        for (const each of [value].flat()) found.push(each);
    }
    return found;
  }

  /** Whether it holds more values than are searched for the files it names. */
  tooMany(): boolean {
    let searched = 0;
    for (const _ of this.walk()) {
      searched += 1;
      if (searched > MAX_NAMED_VALUES) return true;
    }
    return false;
  }

  /** Every key and every value that holds no other, in the order they stand, none left out. */
  words(): readonly string[] {
    const words: string[] = [];
    for (const { key, value } of this.walk()) {
      if (key !== undefined) words.push(key);
      if (!this.isHolder(value)) words.push(String(value));
    }
    return words;
  }

  /** The characters of its keys and of the values that hold no other. */
  length(): number {
    return this.words().reduce((length, word) => length + word.length, 0);
  }

  /** Every value it holds in the order they stand, itself first, each with how many lists and objects are around it. */
  private *walk(): Generator<Held> {
    const left: Held[] = [{ value: this.value, depth: 0 }];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
      yield next;
      const { value, depth } = next;
      if (!this.isHolder(value)) continue;
      const keyed = !Array.isArray(value);
      for (const [key, inner] of Object.entries(value).toReversed())
        left.push({ value: inner, depth: depth + 1, ...(keyed ? { key } : {}) });
    }
  }

  private isHolder(value: unknown): value is object {
    return typeof value === 'object' && value !== null;
  }
}
