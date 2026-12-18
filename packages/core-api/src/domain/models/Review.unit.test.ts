import { TestModels } from '../../../test/TestModels';
import { CopyBlockedFailure } from './CopyBlockedFailure';

const models = new TestModels();

describe('Review', () => {
  describe('acceptBlocked', () => {
    it.each([
      ['went through', { conflicts: [], locked: [], written: 2 }, undefined],
      [
        'has files to pick, before locked ones',
        {
          conflicts: [
            { path: 'a.md', kind: 'deleted' as const },
            { path: 'b.md', kind: 'whole' as const },
          ],
          locked: ['c.md'],
          written: 0,
        },
        new CopyBlockedFailure('conflicts', 2),
      ],
      [
        'has locked files',
        { conflicts: [], locked: ['a.md'], written: 1 },
        new CopyBlockedFailure('locked', 1),
      ],
      [
        'has files the account may not write',
        {
          conflicts: [],
          locked: [],
          refused: { folder: '/srv', paths: ['/srv/a.md'], more: 2, system: 'linux' as const },
          written: 0,
        },
        new CopyBlockedFailure('refused', 3),
      ],
    ])('says why an accept that %s did not finish', (_, report, expected) => {
      // Act
      const failure = models.review.acceptBlocked(report);

      // Assert
      expect(failure).toEqual(expected);
    });
  });
});
