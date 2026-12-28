/**
 * A token told from a name by what its run of characters holds. The run is matched once, then looked at: a lookahead at
 * every start reads a long run again from each prefix in it. A start inside a run that was left out holds no more than
 * the whole run does, so nothing is lost by going past it.
 */
export class MixedRunShape {
  /** `run` is global and its first group is the run after the prefix; it must hold each of `needs`. */
  constructor(
    private readonly run: RegExp,
    private readonly needs: readonly RegExp[],
  ) {}

  /** The text with each token replaced by what `mark` gives. */
  replaced(text: string, mark: () => string): string {
    return text.replace(this.run, (found, rest: string) => (this.holds(rest) ? mark() : found));
  }

  protected holds(run: string): boolean {
    return this.needs.every((needed) => needed.test(run));
  }
}
