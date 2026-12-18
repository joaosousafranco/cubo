/**
 * What one turn cost, as its agent reported it: fresh input, output, input read from the prompt cache and input written to
 * it. `total` counts all four.
 */
export type TurnTokens = {
  readonly input: number;
  readonly output: number;
  readonly cachedRead: number;
  readonly cachedWrite: number;
  readonly total: number;
};

/** How much of a task's input came from the prompt cache: input read from it, of all the input its turns sent. */
export type PromptCache = { readonly read: number; readonly input: number };

/** What a task's turns cost in tokens, and how much of their input the prompt cache served. */
export class Tokens {
  /** Adds one turn's tokens to the cache count so far. */
  withTurn(cache: PromptCache | undefined, tokens: TurnTokens): PromptCache {
    return {
      read: (cache?.read ?? 0) + tokens.cachedRead,
      input: (cache?.input ?? 0) + tokens.input + tokens.cachedRead + tokens.cachedWrite,
    };
  }

  /** The share of input read from the cache, 0 to 1; none before any input. */
  cacheHitRate(cache: PromptCache | undefined): number | undefined {
    return cache && cache.input > 0 ? cache.read / cache.input : undefined;
  }
}
