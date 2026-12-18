import type { DesignFile } from '@cubo/contract/contract/OfficeSnapshot';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { Deck } from '../../models/Deck.types';
import type { DeckFailure } from '../../models/DeckFailure';
import type { DeckFiles } from '../../ports/DeckFiles';
import type { Downloads } from '../../ports/Downloads';

/** Documents the console opens or saves in the browser: decks it previews, files the office made. */
export class DocumentsService {
  constructor(
    private readonly pptx: DeckFiles,
    private readonly download: Downloads,
  ) {}

  /** The PowerPoint deck at a URL, read for a preview; close it when it is no longer shown. */
  openDeck(url: string): Promise<Result<Deck, DeckFailure>> {
    return this.pptx.load(url);
  }

  closeDeck(deck: Deck): void {
    this.pptx.release(deck);
  }

  /** Saves a file the office made, as the browser saves a download. */
  save(file: DesignFile): void {
    this.download.save(file);
  }
}
