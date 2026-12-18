import type { DesignFile } from '@cubo/contract/contract/OfficeSnapshot';
import {
  type ExportFormat,
  type ExportLanguage,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
} from '@cubo/contract/kernel/Designs';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DeckExport, EXPORT_TYPES } from '../../models/DeckExport';
import type { Design } from '../../models/Design';
import type { DesignNotFoundFailure } from '../../models/DesignNotFoundFailure';
import type { ExportFailure } from '../../models/ExportFailure';
import { InvalidDesignFailure } from '../../models/InvalidDesignFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DeckRenderer, SlideFileWriter } from '../../ports/DeckRenderer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignStudio } from '../design-studio/DesignStudio';

export type ExportFailures = DesignNotFoundFailure | InvalidDesignFailure | ExportFailure;

const SIZE = { width: SLIDE_WIDTH, height: SLIDE_HEIGHT };

/**
 * Makes a deck into a file to save: one web page that plays it and carries the mock-ups it points to, a PDF of that page
 * printed, or a presentation file with a picture of each slide and its speaker notes.
 */
@Injectable()
export class DeckExports {
  constructor(
    private readonly studio: DesignStudio,
    private readonly renderer: DeckRenderer,
    private readonly writer: SlideFileWriter,
    private readonly deckExport: DeckExport,
    private readonly pageDocument: PageDocument,
  ) {}

  async export(
    designId: string,
    format: ExportFormat,
    language: ExportLanguage,
  ): Promise<Result<DesignFile, ExportFailures>> {
    const [deck, missing] = this.studio.get(designId);
    if (missing) return Fail(missing);
    if (deck.kind !== 'deck')
      return Fail(new InvalidDesignFailure('Only a slide deck exports to a file.'));
    const [bytes, failure] = await this.bytes(deck, format, language);
    if (failure) return Fail(failure);
    return Ok({
      fileName: this.deckExport.exportFileName(deck, format),
      mimeType: EXPORT_TYPES[format].mimeType,
      data: Buffer.from(bytes).toString('base64'),
    });
  }

  private async bytes(
    deck: Design,
    format: ExportFormat,
    language: ExportLanguage,
  ): Promise<Result<Uint8Array, ExportFailure>> {
    const document = () =>
      this.deckExport.deckDocument(deck, this.studio.list(deck.floorId), language);
    if (format === 'html') return Ok(new TextEncoder().encode(document()));
    if (format === 'pdf') return this.renderer.pdf(document(), SIZE);
    const [pictures, failure] = await this.renderer.pictures(
      deck.slides.map((slide) => this.pageDocument.of(slide.html)),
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
