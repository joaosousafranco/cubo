import type { DocsVideo } from '../../models/DocsVideo';
import { DocsService } from './DocsService';

const video: DocsVideo = {
  id: 'review',
  versions: {
    en: { src: '/videos/cubo-review-en.mp4', poster: '/videos/cubo-review-en.jpg', minutes: 1.5 },
    pt: { src: '/videos/cubo-review-pt.mp4', poster: '/videos/cubo-review-pt.jpg', minutes: 1.6 },
  },
};

describe('DocsService', () => {
  describe('Behavior', () => {
    it('matches a question that holds every word, ignoring accents and capitals', () => {
      // Arrange
      const service = new DocsService();

      // Act
      const matches = {
        accents: service.matches('REVISAO  pedido', 'Revisão de um pedido de alteração'),
        accentedQuery: service.matches('revisão', 'revisao'),
        capitals: service.matches('merge', 'How do I MERGE a task?'),
      };

      // Assert
      expect(matches).toEqual({ accents: true, accentedQuery: true, capitals: true });
    });

    it('does not match when a word is missing', () => {
      // Arrange
      const service = new DocsService();

      // Act
      const matches = service.matches('merge video', 'How do I merge a task?');

      // Assert
      expect(matches).toBe(false);
    });

    it('matches everything for an empty search', () => {
      // Arrange
      const service = new DocsService();

      // Act
      const matches = service.matches('   ', 'anything');

      // Assert
      expect(matches).toBe(true);
    });

    it('picks the recording of the console language, by its base code', () => {
      // Arrange
      const service = new DocsService();

      // Act
      const picked = {
        portugal: service.pickVersion(video, 'pt-PT').src,
        plain: service.pickVersion(video, 'pt').src,
        english: service.pickVersion(video, 'en-GB').src,
      };

      // Assert
      expect(picked).toEqual({
        portugal: '/videos/cubo-review-pt.mp4',
        plain: '/videos/cubo-review-pt.mp4',
        english: '/videos/cubo-review-en.mp4',
      });
    });

    it('falls back to English for a language without a recording', () => {
      // Arrange
      const service = new DocsService();

      // Act
      const picked = service.pickVersion(video, 'fr');

      // Assert
      expect(picked.src).toBe('/videos/cubo-review-en.mp4');
    });
  });
});
