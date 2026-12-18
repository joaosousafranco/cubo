import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { Deck } from '../models/Deck.types';
import type { DeckFailure } from '../models/DeckFailure';

/** Reads a PowerPoint deck at a URL for a preview, and lets go of what it holds once the deck is no longer shown. */
export type DeckFiles = {
  load(url: string): Promise<Result<Deck, DeckFailure>>;
  release(deck: Deck): void;
};
