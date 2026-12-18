import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';

import { renderWithOffice } from '../../../../test/renderWithOffice';
import type { Box, Deck, Paragraph, TextBody } from '../../../domain/models/Deck.types';
import { DeckFailure } from '../../../domain/models/DeckFailure';
import { DocumentsService } from '../../../domain/services/documents-service/DocumentsService';
import { SlidesPreview } from './SlidesPreview';

const URL_OF_DECK = '/api/files/deck.pptx?token=t';

const box = (overrides: Partial<Box> = {}): Box => ({
  x: 10,
  y: 20,
  w: 300,
  h: 100,
  rotation: 0,
  flipH: false,
  flipV: false,
  ...overrides,
});

const paragraph = (overrides: Partial<Paragraph> = {}): Paragraph => ({
  align: 'left',
  level: 0,
  bullet: null,
  spaceBefore: 0,
  spaceAfter: 0,
  marginLeft: 0,
  indent: 0,
  lineHeight: 1.2,
  size: 18,
  runs: [
    {
      text: 'Words',
      size: 18,
      bold: false,
      italic: false,
      underline: false,
      color: '#000000',
      font: null,
    },
  ],
  ...overrides,
});

const body = (paragraphs: readonly Paragraph[], anchor: TextBody['anchor'] = 'top'): TextBody => ({
  anchor,
  inset: [10, 5, 10, 5],
  paragraphs,
});

const aDeck = (overrides: Partial<Deck> = {}): Deck => ({
  width: 960,
  height: 540,
  slides: [{ background: '#ffffff', backgroundImage: null, items: [] }],
  urls: [],
  ...overrides,
});

/** A deck that arrives when the test says so. */
function deferredDeck() {
  let answer: (result: Result<Deck, DeckFailure>) => void = () => undefined;
  const arriving = new Promise<Result<Deck, DeckFailure>>((resolve) => {
    answer = resolve;
  });
  return {
    arriving,
    arrive: (result: Result<Deck, DeckFailure>) => act(async () => answer(result)),
  };
}

const openDeck = vi.fn<DocumentsService['openDeck']>();
const closeDeck = vi.fn<DocumentsService['closeDeck']>();

function renderPreview(url: string) {
  return renderWithOffice(<SlidesPreview url={url} />, {
    overrides: [
      { type: DocumentsService, instance: mock<DocumentsService>({ openDeck, closeDeck }) },
    ],
  });
}

/** A ResizeObserver whose callback the test calls. */
function observeResizes() {
  const observed: { callback: () => void; disconnected: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly entry: { callback: () => void; disconnected: boolean };
      constructor(callback: () => void) {
        this.entry = { callback, disconnected: false };
        observed.push(this.entry);
      }
      observe(): void {}
      disconnect(): void {
        this.entry.disconnected = true;
      }
    },
  );
  return observed;
}

describe('SlidesPreview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('Render', () => {
    it('reads the deck at the URL and shows each slide as wide as the space it has', async () => {
      // Arrange
      const observed = observeResizes();
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(480);
      openDeck.mockResolvedValue(Ok(aDeck({ slides: [aDeck().slides[0]!, aDeck().slides[0]!] })));

      // Act
      renderPreview(URL_OF_DECK);

      // Assert
      expect(screen.getByText('Reading the slides…')).toBeInTheDocument();
      const deck = await screen.findByRole('region', { name: 'A presentation of 2 slides' });
      expect(openDeck).toHaveBeenCalledWith(URL_OF_DECK);
      expect(
        within(deck)
          .getAllByRole('figure')
          .map((figure) => figure.textContent),
      ).toEqual(['Slide 1 of 2', 'Slide 2 of 2']);
      const [first] = within(deck).getAllByRole('img');
      await waitFor(() =>
        expect(first!.parentElement).toHaveStyle({ width: '480px', height: '270px' }),
      );
      expect(first).toHaveStyle({ transform: 'scale(0.5)', width: '960px', height: '540px' });

      // Act
      width.mockReturnValue(5000);
      act(() => observed.at(-1)!.callback());

      // Assert
      expect(first).toHaveStyle({ transform: `scale(${1100 / 960})` });
    });

    it('says when the deck has no slides', async () => {
      // Arrange
      openDeck.mockResolvedValue(Ok(aDeck({ slides: [] })));

      // Act
      renderPreview(URL_OF_DECK);

      // Assert
      expect(await screen.findByText('This presentation has no slides.')).toBeInTheDocument();
    });

    it('draws shapes with their text, pictures, lines, tables and stand-ins over the background', async () => {
      // Arrange
      const bulleted = paragraph({
        bullet: '•',
        indent: -24,
        marginLeft: 24,
        runs: [
          {
            text: 'Bold point',
            size: 20,
            bold: true,
            italic: true,
            underline: true,
            color: '#ff0000',
            font: 'Inter',
          },
        ],
      });
      const numbered = paragraph({ bullet: '1.', indent: 0, align: 'center', runs: [] });
      const deck = aDeck({
        slides: [
          {
            background: '#eeeeee',
            backgroundImage: 'blob:background',
            items: [
              {
                kind: 'shape',
                box: box({ flipH: true, flipV: true }),
                geometry: 'ellipse',
                fill: '#00ff00',
                image: null,
                line: { color: '#0000ff', width: 2 },
                text: body([bulleted, numbered], 'middle'),
              },
              {
                kind: 'shape',
                box: box({ rotation: 30 }),
                geometry: 'roundRect',
                fill: null,
                image: 'blob:texture',
                line: null,
                text: body([paragraph()], 'bottom'),
              },
              {
                kind: 'shape',
                box: box(),
                geometry: 'rect',
                fill: null,
                image: null,
                line: null,
                text: null,
              },
              { kind: 'image', box: box(), src: 'blob:photo' },
              {
                kind: 'line',
                box: box({ flipH: true, flipV: true }),
                line: { color: '#123456', width: 3 },
              },
              { kind: 'line', box: box(), line: { color: '#123456', width: 1 } },
              {
                kind: 'table',
                box: box(),
                columns: [100, 200],
                rows: [
                  {
                    height: 40,
                    cells: [{ span: 2, fill: '#cccccc', text: body([paragraph({ runs: [] })]) }],
                  },
                  { height: 40, cells: [{ span: 1, fill: null, text: body([paragraph()]) }] },
                ],
              },
              { kind: 'other', box: box(), label: 'chart' },
            ],
          },
          { background: '#ffffff', backgroundImage: null, items: [] },
        ],
      });
      openDeck.mockResolvedValue(Ok(deck));

      // Act
      renderPreview(URL_OF_DECK);

      // Assert
      const [slide, plain] = await screen.findAllByRole('img');
      expect(slide).toHaveAccessibleName('Bold point · Words · Words');
      expect(slide!.style.background).toContain('url("blob:background")');
      expect(plain).toHaveStyle({ background: '#ffffff' });
      const [ellipse, rounded, empty, photo, crossed, straight, table, chart] =
        slide!.querySelectorAll<HTMLElement>(':scope > *');
      expect(ellipse).toHaveStyle({
        borderRadius: '50%',
        border: '2px solid #0000ff',
        transform: 'rotate(0deg) scale(-1, -1)',
      });
      expect(ellipse!.firstElementChild).toHaveStyle({
        justifyContent: 'center',
        transform: 'scale(-1, -1)',
      });
      const [point, number] = [...ellipse!.querySelectorAll('p')];
      expect(point!.firstElementChild).toHaveStyle({ width: '24px' });
      expect(point!.lastElementChild).toHaveStyle({
        fontWeight: '700',
        fontStyle: 'italic',
        textDecoration: 'underline',
        fontFamily: '"Inter", Calibri, Arial, sans-serif',
      });
      expect(number!.firstElementChild).toHaveAttribute('style', 'margin-right: 0.4em;');
      expect(rounded).toHaveStyle({
        borderRadius: '16.67px',
        transform: 'rotate(30deg) scale(1, 1)',
      });
      expect(rounded!.style.background).toContain('url("blob:texture")');
      expect(rounded!.firstElementChild).toHaveStyle({ justifyContent: 'flex-end' });
      expect(rounded!.firstElementChild).not.toHaveStyle({ transform: 'scale(1, 1)' });
      expect(empty!.children).toHaveLength(0);
      expect(photo).toHaveAttribute('src', 'blob:photo');
      expect(crossed!.querySelector('line')).toHaveAttribute('x1', '300');
      expect(straight!.querySelector('line')).toHaveAttribute('x2', '300');
      expect(
        within(table!)
          .getAllByRole('cell')
          .map((cell) => cell.getAttribute('colspan')),
      ).toEqual(['2', '1']);
      expect(chart).toHaveTextContent('Chart');
    });
  });

  describe('Behavior', () => {
    it('lets go of the pictures when it is closed, also when the deck arrives after it closed', async () => {
      // Arrange
      const shownDeck = aDeck({ urls: ['blob:a'] });
      const lateDeck = aDeck({ urls: ['blob:b'] });
      const late = deferredDeck();
      openDeck.mockResolvedValueOnce(Ok(shownDeck)).mockReturnValueOnce(late.arriving);
      const shown = renderPreview(URL_OF_DECK);
      await screen.findByRole('region');
      const early = renderPreview('/other');

      // Act
      shown.unmount();
      early.unmount();
      await late.arrive(Ok(lateDeck));

      // Assert
      expect(closeDeck.mock.calls).toEqual([[shownDeck], [lateDeck]]);
    });
  });

  describe('Error handling', () => {
    it('says when the deck cannot be read', async () => {
      // Arrange
      openDeck
        .mockResolvedValueOnce(Fail(new DeckFailure('unreachable')))
        .mockResolvedValueOnce(Fail(new DeckFailure('not-a-zip')));

      // Act
      renderPreview('/a');
      renderPreview('/b');

      // Assert
      await waitFor(() =>
        expect(
          screen.getAllByText(
            'These slides could not be shown here. Open the file in its program.',
          ),
        ).toHaveLength(2),
      );
    });

    it('lets go of nothing when a deck that could not be read is closed, also when it fails after it closed', async () => {
      // Arrange
      const late = deferredDeck();
      openDeck
        .mockResolvedValueOnce(Fail(new DeckFailure('damaged')))
        .mockReturnValueOnce(late.arriving);
      const shown = renderPreview(URL_OF_DECK);
      await screen.findByText(
        'These slides could not be shown here. Open the file in its program.',
      );
      const early = renderPreview('/other');

      // Act
      shown.unmount();
      early.unmount();
      await late.arrive(Fail(new DeckFailure('damaged')));

      // Assert
      expect(closeDeck).not.toHaveBeenCalled();
    });
  });
});
