import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { DesignFile } from '#shared/contract/OfficeSnapshot';
import { type ExportFormat, type ExportLanguage, SLIDE_HEIGHT, SLIDE_WIDTH } from '#shared/kernel/Designs';
import { pageDocument } from '#shared/kernel/PageDocument';

import { deckDocument, EXPORT_TYPES, exportFileName } from '../../models/design/DeckExport';
import type { Design } from '../../models/design/Design';
import type { DesignNotFoundFailure } from '../../models/design/failures/DesignNotFoundFailure';
import type { ExportFailure } from '../../models/design/failures/ExportFailure';
import { InvalidDesignFailure } from '../../models/design/failures/InvalidDesignFailure';
import type { DeckRenderer, SlideFileWriter } from '../../ports/DeckRenderer';
import type { DesignStudio } from './DesignStudio';

export type ExportFailures = DesignNotFoundFailure | InvalidDesignFailure | ExportFailure;

const SIZE = { width: SLIDE_WIDTH, height: SLIDE_HEIGHT };

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/**
 * Makes a deck into a file to save: one web page that plays it and carries the mock-ups it points to, a PDF of that page
 * printed, or a presentation file with a picture of each slide and its speaker notes.
 */
export class DeckExports {
  constructor(
    private readonly studio: Pick<DesignStudio, 'get' | 'list'>,
    private readonly renderer: DeckRenderer,
    private readonly writer: SlideFileWriter,
  ) {}

  async export(
    designId: string,
    format: ExportFormat,
    language: ExportLanguage,
  ): Promise<Result<DesignFile, ExportFailures>> {
    const [deck, missing] = this.studio.get(designId);
    if (missing) return Fail(missing);
    if (deck.kind !== 'deck') return Fail(new InvalidDesignFailure('Only a slide deck exports to a file.'));
    const [bytes, failure] = await this.bytes(deck, format, language);
    if (failure) return Fail(failure);
    return Ok({ fileName: exportFileName(deck, format), mimeType: EXPORT_TYPES[format].mimeType, data: base64(bytes) });
  }

  private async bytes(
    deck: Design,
    format: ExportFormat,
    language: ExportLanguage,
  ): Promise<Result<Uint8Array, ExportFailure>> {
    const document = () => deckDocument(deck, this.studio.list(deck.floorId), language);
    if (format === 'html') return Ok(new TextEncoder().encode(document()));
    if (format === 'pdf') return this.renderer.pdf(document(), SIZE);
    const [pictures, failure] = await this.renderer.pictures(
      deck.slides.map((slide) => pageDocument(slide.html)),
      SIZE,
    );
    if (failure) return Fail(failure);
    const slides = deck.slides.map((slide, index) => ({
      title: slide.title,
      picture: pictures[index] ?? new Uint8Array(),
      ...(slide.notes ? { notes: slide.notes } : {}),
    }));
    return this.writer.pptx(deck.title, slides, SIZE);
  }
}
