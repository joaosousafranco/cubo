import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { aDeck, aDesign } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { DesignNotFoundFailure } from '../../models/DesignNotFoundFailure';
import { ExportFailure } from '../../models/ExportFailure';
import { InvalidDesignFailure } from '../../models/InvalidDesignFailure';
import type { DeckRenderer, SlideFileWriter } from '../../ports/DeckRenderer';
import { DeckExports } from './DeckExports';

const models = new TestModels();

const SIZE = { width: 1280, height: 720 };

async function setup(renderer: Partial<DeckRenderer> = {}, writer: Partial<SlideFileWriter> = {}) {
  const office = testOffice({ designs: [aDesign(), aDeck()] });
  await office.designs.load();
  const drawn: DeckRenderer = {
    pdf: vi.fn(async () => Ok(new Uint8Array([37, 80, 68, 70]))),
    pictures: vi.fn(async (pages: readonly string[]) => Ok(pages.map(() => new Uint8Array([1])))),
    ...renderer,
  };
  const written: SlideFileWriter = {
    pptx: vi.fn(async () => Ok(new Uint8Array([80, 75]))),
    ...writer,
  };
  return {
    exports: new DeckExports(
      office.designs,
      drawn,
      written,
      models.deckExport,
      models.pageDocument,
    ),
    drawn,
    written,
  };
}

const NO_CHROME = new ExportFailure('no chrome');
const noPdf: DeckRenderer['pdf'] = async () => Fail(NO_CHROME);
const noPictures: DeckRenderer['pictures'] = async () => Fail(NO_CHROME);
const noFile: SlideFileWriter['pptx'] = async () => Fail(NO_CHROME);

const text = (data: string | undefined) => Buffer.from(data ?? '', 'base64').toString();

describe('DeckExports', () => {
  it('makes a deck into one web page carrying the mock-ups it points to', async () => {
    // Arrange
    const { exports } = await setup();

    // Act
    const [file] = await exports.export('deck-1', 'html', 'en');

    // Assert
    expect({
      fileName: file?.fileName,
      mimeType: file?.mimeType,
      page: text(file?.data).startsWith('<!doctype html>'),
      mockup: text(file?.data).includes('id="mockup-design-1-b-s2"'),
    }).toEqual({ fileName: 'plan.html', mimeType: 'text/html', page: true, mockup: true });
  });

  it('prints that page to a PDF at a slide’s size', async () => {
    // Arrange
    const { exports, drawn } = await setup();

    // Act
    const [file] = await exports.export('deck-1', 'pdf', 'pt');

    // Assert
    expect({
      file: [file?.fileName, file?.mimeType, text(file?.data)],
      printed: vi
        .mocked(drawn.pdf)
        .mock.calls.map(([document, size]) => [document.includes('lang="pt-PT"'), size]),
    }).toEqual({ file: ['plan.pdf', 'application/pdf', '%PDF'], printed: [[true, SIZE]] });
  });

  it('writes a presentation file of a picture per slide, with its notes', async () => {
    // Arrange
    const { exports, drawn, written } = await setup();

    // Act
    const [file] = await exports.export('deck-1', 'pptx', 'en');

    // Assert
    expect({
      file: [file?.fileName, text(file?.data)],
      pages: vi
        .mocked(drawn.pictures)
        .mock.calls[0]?.[0].map((page) => page.includes('Content-Security-Policy')),
      slides: vi
        .mocked(written.pptx)
        .mock.calls.map(([title, slides, size]) => [
          title,
          slides.map((slide) => [slide.title, slide.picture.length, slide.notes]),
          size,
        ]),
    }).toEqual({
      file: ['plan.pptx', 'PK'],
      pages: [true, true, true],
      slides: [
        [
          'Plan',
          [
            ['Checkout', 1, 'Say why.'],
            ['Rollout', 1, undefined],
            ['Risks & "gaps"', 1, undefined],
          ],
          SIZE,
        ],
      ],
    });
  });

  it('leaves a slide without a picture blank when the renderer drew fewer', async () => {
    // Arrange
    const { exports, written } = await setup({
      pictures: vi.fn(async () => Ok([new Uint8Array([1])])),
    });

    // Act
    await exports.export('deck-1', 'pptx', 'en');

    // Assert
    expect(vi.mocked(written.pptx).mock.calls[0]?.[1].map((slide) => slide.picture.length)).toEqual(
      [1, 0, 0],
    );
  });

  it.each([
    ['a design that is gone', 'gone', 'html', DesignNotFoundFailure],
    ['a mock-up', 'design-1', 'html', InvalidDesignFailure],
  ] as const)('refuses %s', async (_, designId, format, failure) => {
    // Arrange
    const { exports } = await setup();

    // Act
    const [, refused] = await exports.export(designId, format, 'en');

    // Assert
    expect(refused).toBeInstanceOf(failure);
  });

  it.each([
    ['the PDF', 'pdf', { pdf: noPdf }, {}],
    ['the pictures', 'pptx', { pictures: noPictures }, {}],
    ['the presentation file', 'pptx', {}, { pptx: noFile }],
  ] satisfies [string, 'pdf' | 'pptx', Partial<DeckRenderer>, Partial<SlideFileWriter>][])(
    'fails when %s cannot be made',
    async (_, format, renderer, writer) => {
      // Arrange
      const { exports } = await setup(renderer, writer);

      // Act
      const [, failure] = await exports.export('deck-1', format, 'en');

      // Assert
      expect(failure).toBe(NO_CHROME);
    },
  );
});
