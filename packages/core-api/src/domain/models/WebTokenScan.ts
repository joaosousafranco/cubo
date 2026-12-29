/** A JSON web token starts with this: a JSON object, written in base64. */
const START = 'eyJ';
/** The least characters each part of one has: the first after its start. */
const PART = 5;
const DOT = '.';
const WORD = /[A-Za-z0-9_]/;
const DASH = '-';

/** A run of the characters a part is made of, and where a token could start in it. */
type Run = { readonly begins: number; readonly ends: number; readonly header: number | undefined };

/**
 * Finds the JSON web tokens of a text: three parts with a dot between them, the first from `eyJ` where a word starts. It
 * reads the text once, whatever it holds. A regular expression reads a long run again from every `eyJ` in it, and no
 * limit on the first part can stop that without leaving long tokens in.
 */
export class WebTokenScan {
  private read = 0;

  constructor(private readonly text: string) {}

  /** How often a character of the text has been read so far. */
  get charactersRead(): number {
    return this.read;
  }

  /** The text with each token replaced by what `mark` gives. */
  replaced(mark: () => string): string {
    let result = '';
    let kept = 0;
    // The last run, and the one before when the last is a part after it.
    let before: Run | undefined;
    let last: Run | undefined;
    let at = 0;
    while (at < this.text.length) {
      const run = this.runFrom(at);
      if (run.ends === run.begins) {
        at = run.ends + 1;
        continue;
      }
      at = run.ends;
      const follows = last !== undefined && this.follows(last, run);
      if (follows && before?.header !== undefined) {
        result += this.text.slice(kept, before.header) + mark();
        kept = run.ends;
        before = last = undefined;
        continue;
      }
      before = follows ? last : undefined;
      last = run;
    }
    return result + this.text.slice(kept);
  }

  /** Whether `next` is a part after `run`: one dot between them, and long enough. */
  private follows(run: Run, next: Run): boolean {
    return (
      next.begins === run.ends + 1 && this.at(run.ends) === DOT && next.ends - next.begins >= PART
    );
  }

  /** The run that starts at `begins`, empty when no part's character stands there. */
  private runFrom(begins: number): Run {
    let ends = begins;
    let header: number | undefined;
    let starts = true;
    for (let char = this.at(ends); char === DASH || WORD.test(char); char = this.at(ends)) {
      if (header === undefined && starts && this.startsAt(ends)) header = ends;
      starts = char === DASH;
      ends += 1;
    }
    const long = header !== undefined && ends - header - START.length >= PART;
    return { begins, ends, header: long ? header : undefined };
  }

  private startsAt(from: number): boolean {
    for (let index = 0; index < START.length; index += 1)
      if (this.at(from + index) !== START[index]) return false;
    return true;
  }

  private at(index: number): string {
    this.read += 1;
    return this.text.charAt(index);
  }
}
