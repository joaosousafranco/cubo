import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { ExportFailure } from '../src/domain/models/ExportFailure';
import type { DeckRenderer, SlideFileWriter, SlidePicture } from '../src/domain/ports/DeckRenderer';

/** Draws nothing: a PDF says what it printed, a picture is one byte, a presentation file names its slides. */
export class FakeDeckRenderer implements DeckRenderer, SlideFileWriter {
  async pdf(document: string): Promise<Result<Uint8Array, ExportFailure>> {
    return Ok(new TextEncoder().encode(`PDF of ${document.length} characters`));
  }

  async pictures(pages: readonly string[]): Promise<Result<Uint8Array[], ExportFailure>> {
    return Ok(pages.map(() => new Uint8Array([1])));
  }

  async pptx(
    title: string,
    slides: readonly SlidePicture[],
  ): Promise<Result<Uint8Array, ExportFailure>> {
    return Ok(
      new TextEncoder().encode(`${title}: ${slides.map((slide) => slide.title).join(', ')}`),
    );
  }
}
