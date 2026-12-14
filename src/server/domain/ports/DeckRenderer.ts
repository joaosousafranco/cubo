import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { ExportFailure } from '../models/design/failures/ExportFailure';

/** The size of a page, in CSS pixels. */
export type PageSize = { readonly width: number; readonly height: number };

/** Draws pages as a browser would: a document into a PDF, or each page into a picture. */
export interface DeckRenderer {
  /** The document printed: a page per printed page. */
  pdf(document: string, size: PageSize): Promise<Result<Uint8Array, ExportFailure>>;
  /** A PNG picture of each page, drawn at the size. */
  pictures(pages: readonly string[], size: PageSize): Promise<Result<Uint8Array[], ExportFailure>>;
}

/** One slide of a presentation file: a picture of the slide, its title and its speaker notes. */
export type SlidePicture = { readonly title: string; readonly picture: Uint8Array; readonly notes?: string };

/** Writes a presentation file of slides, one picture each. */
export interface SlideFileWriter {
  pptx(title: string, slides: readonly SlidePicture[], size: PageSize): Promise<Result<Uint8Array, ExportFailure>>;
}
