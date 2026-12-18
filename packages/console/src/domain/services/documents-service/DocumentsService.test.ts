import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { Deck } from '../../models/Deck.types';
import type { DeckFiles } from '../../ports/DeckFiles';
import type { Downloads } from '../../ports/Downloads';
import { DocumentsService } from './DocumentsService';

const DECK: Deck = { width: 960, height: 540, slides: [], urls: ['blob:a'] };

describe('DocumentsService', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Behavior', () => {
    it('opens a deck through the reader and closes it there', async () => {
      // Arrange
      const load = vi.fn(async () => Ok(DECK));
      const release = vi.fn();
      const service = new DocumentsService(mock<DeckFiles>({ load, release }), mock<Downloads>({}));

      // Act
      const opened = await service.openDeck('/raw/deck.pptx');
      service.closeDeck(DECK);

      // Assert
      expect({ opened, loaded: load.mock.calls, released: release.mock.calls }).toEqual({
        opened: Ok(DECK),
        loaded: [['/raw/deck.pptx']],
        released: [[DECK]],
      });
    });

    it('saves a file as a download', () => {
      // Arrange
      const save = vi.fn();
      const service = new DocumentsService(mock<DeckFiles>({}), mock<Downloads>({ save }));
      const file = { fileName: 'plan.pdf', mimeType: 'application/pdf', data: 'JVBERg==' };

      // Act
      service.save(file);

      // Assert
      expect(save.mock.calls).toEqual([[file]]);
    });
  });
});
