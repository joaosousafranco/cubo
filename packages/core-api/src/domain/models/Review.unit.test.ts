import { TestModels } from '../../../test/TestModels';
import { CopyBlockedFailure } from './CopyBlockedFailure';

const models = new TestModels();

describe('Review', () => {
  describe('isAnswer', () => {
    it.each([
      ['its changes were read and are none', { files: [] }, 0, {}, true],
      ['its changes could not be read', { files: [], known: false as const }, 0, {}, false],
      ['its changes were never listed', undefined, 0, {}, false],
      ['it changed a file', { files: [{ path: 'a.md', change: 'new' as const }] }, 0, {}, false],
      ['it intends a spec change', { files: [] }, 1, {}, false],
      [
        'it is one attempt of a race',
        { files: [] },
        0,
        { race: { id: 'race-1', attempt: 1, of: 2 } },
        false,
      ],
    ])('says whether a packet is an answer when %s', (_, changed, deltas, task, expected) => {
      // Act
      const answer = models.review.isAnswer(task, changed, deltas);

      // Assert
      expect(answer).toBe(expected);
    });
  });

  describe('sameUncommitted', () => {
    const two = { paths: ['a.ts', 'b.ts'], count: 2 };
    it.each([
      ['neither lists files', undefined, undefined, true],
      ['both list the same files', two, { paths: ['a.ts', 'b.ts'], count: 2 }, true],
      ['only one lists files', two, undefined, false],
      ['they list other files', two, { paths: ['a.ts', 'c.ts'], count: 2 }, false],
      ['they count more files than they list', two, { paths: ['a.ts', 'b.ts'], count: 3 }, false],
    ])('says whether two notes match when %s', (_, listed, now, expected) => {
      // Act
      const same = models.review.sameUncommitted(listed, now);

      // Assert
      expect(same).toBe(expected);
    });
  });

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
