import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import PptxGenJS from 'pptxgenjs';

import { ExportFailure } from '../../domain/models/ExportFailure';
import type { PageSize, SlideFileWriter, SlidePicture } from '../../domain/ports/DeckRenderer';

/** CSS pixels in an inch: a slide's size in a presentation file is in inches. */
const PIXELS_PER_INCH = 96;

/** A presentation file with a slide per picture, each filling its slide, with the slide's title and speaker notes. */
@Injectable()
export class PptxSlideFile implements SlideFileWriter {
  async pptx(
    title: string,
    slides: readonly SlidePicture[],
    size: PageSize,
  ): Promise<Result<Uint8Array, ExportFailure>> {
    const width = size.width / PIXELS_PER_INCH;
    const height = size.height / PIXELS_PER_INCH;
    const presentation = new PptxGenJS();
    presentation.defineLayout({ name: 'DECK', width, height });
    presentation.layout = 'DECK';
    presentation.title = title;
    for (const slide of slides) {
      const page = presentation.addSlide();
      page.addImage({
        data: `image/png;base64,${Buffer.from(slide.picture).toString('base64')}`,
        x: 0,
        y: 0,
        w: width,
        h: height,
        altText: slide.title,
      });
      if (slide.notes) page.addNotes(slide.notes);
    }
    try {
      const file = await this.write(presentation);
      return file instanceof Uint8Array
        ? Ok(file)
        : Fail(new ExportFailure('The presentation file came out empty.'));
    } catch (error) {
      return Fail(
        new ExportFailure(`The presentation file could not be written: ${String(error)}`),
      );
    }
  }

  protected write(presentation: PptxGenJS): ReturnType<PptxGenJS['write']> {
    return presentation.write({ outputType: 'uint8array' });
  }
}
