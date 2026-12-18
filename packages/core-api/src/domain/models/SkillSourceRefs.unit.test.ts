import { TestModels } from '../../../test/TestModels';
import { InvalidSkillSourceFailure } from './InvalidSkillSourceFailure';

const models = new TestModels();

const NOW = '2026-12-12T10:00:00.000Z';

describe('SkillSourceRefs', () => {
  describe('skillSourceFrom', () => {
    it('keeps a web address, trimmed', () => {
      // Act
      const [source] = models.skillSourceRefs.skillSourceFrom({
        id: 's1',
        kind: 'git',
        url: ' https://example.com/a/b.git ',
        now: NOW,
      });

      // Assert
      expect(source).toEqual({
        id: 's1',
        kind: 'git',
        url: 'https://example.com/a/b.git',
        addedAt: NOW,
      });
    });

    it.each(['not a url', 'ftp://example.com/skills', 'file:///home/me/skills'])(
      'refuses %s',
      (url) => {
        // Act
        const [, failure] = models.skillSourceRefs.skillSourceFrom({
          id: 's1',
          kind: 'registry',
          url,
          now: NOW,
        });

        // Assert
        expect(failure).toBeInstanceOf(InvalidSkillSourceFailure);
      },
    );
  });
});
