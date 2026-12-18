import { TestModels } from '../../../test/TestModels';
import { CopyTooLargeFailure } from './TaskCopy';

const models = new TestModels();

describe('TaskCopyMerge', () => {
  describe('changesOf', () => {
    it('lists the files added, changed and deleted since the base, in path order', () => {
      // Arrange
      const base = { 'b.txt': 'h1', 'c.txt': 'h2', 'd.txt': 'h3' };
      const now = { 'a.txt': 'h4', 'b.txt': 'h1', 'c.txt': 'h5' };

      // Act
      const changes = models.taskCopyMerge.changesOf(base, now);

      // Assert
      expect(changes).toEqual([
        { path: 'a.txt', change: 'new' },
        { path: 'c.txt', change: 'changed' },
        { path: 'd.txt', change: 'deleted' },
      ]);
    });

    it('leaves out the paths left out of the copy and everything inside them', () => {
      // Arrange
      const now = { 'secret/key.pem': 'h1', secret: 'h2', 'secrets.txt': 'h3', 'locked.txt': 'h4' };

      // Act
      const changes = models.taskCopyMerge.changesOf({}, now, ['secret', 'locked.txt']);
      const whole = models.taskCopyMerge.changesOf({}, now, ['']);

      // Assert
      expect({ changes, whole }).toEqual({
        changes: [{ path: 'secrets.txt', change: 'new' }],
        whole: [],
      });
    });
  });

  describe('planAccept', () => {
    it('takes what the floor kept as it was, merges what both changed and skips what is already the same', () => {
      // Arrange
      const base = {
        'kept.txt': 'b1',
        'both.txt': 'b2',
        'same.txt': 'b3',
        'untouched.txt': 'b4',
        'gone.txt': 'b5',
      };
      const copy = {
        'kept.txt': 'c1',
        'both.txt': 'c2',
        'same.txt': 'c3',
        'untouched.txt': 'b4',
        'new.txt': 'c5',
      };
      const floor = {
        'kept.txt': 'b1',
        'both.txt': 'f2',
        'same.txt': 'c3',
        'untouched.txt': 'f4',
        'gone.txt': 'b5',
      };

      // Act
      const plan = models.taskCopyMerge.planAccept(base, copy, floor);

      // Assert
      expect(plan).toEqual({ take: ['gone.txt', 'kept.txt', 'new.txt'], merge: ['both.txt'] });
    });
  });

  describe('mergeFile', () => {
    it.each([
      ['task', { kind: 'take' }],
      ['floor', { kind: 'keep' }],
    ] as const)('follows the user’s pick of the %s version', (pick, expected) => {
      // Act
      const outcome = models.taskCopyMerge.mergeFile({ base: 'a', floor: 'b', copy: 'c' }, pick);

      // Assert
      expect(outcome).toEqual(expected);
    });

    it('merges changes to different lines', () => {
      // Act
      const outcome = models.taskCopyMerge.mergeFile(
        { base: 'a\nb\nc\n', floor: 'A\nb\nc\n', copy: 'a\nb\nC\n' },
        undefined,
      );

      // Assert
      expect(outcome).toEqual({ kind: 'write', text: 'A\nb\nC\n' });
    });

    it('merges a file both sides added from an empty base', () => {
      // Act
      const outcome = models.taskCopyMerge.mergeFile(
        { base: undefined, floor: 'same\n', copy: 'same\n' },
        undefined,
      );

      // Assert
      expect(outcome).toEqual({ kind: 'write', text: 'same\n' });
    });

    it.each([
      ['the floor deleted it', { base: 'a', floor: undefined, copy: 'b' }, 'deleted'],
      ['the task deleted it', { base: 'a', floor: 'b', copy: undefined }, 'deleted'],
      ['its base was not kept', { base: null, floor: 'b', copy: 'c' }, 'whole'],
      ['the floor’s is not text', { base: 'a', floor: null, copy: 'c' }, 'whole'],
      ['the task’s is not text', { base: 'a', floor: 'b', copy: null }, 'whole'],
      ['both changed the same line', { base: 'a\n', floor: 'b\n', copy: 'c\n' }, 'lines'],
    ] as const)('conflicts when %s', (_, sides, conflict) => {
      // Act
      const outcome = models.taskCopyMerge.mergeFile(sides, undefined);

      // Assert
      expect(outcome).toEqual({ kind: 'conflict', conflict });
    });
  });

  describe('CopyTooLargeFailure', () => {
    it('says how large the folder is', () => {
      // Act
      const failure = new CopyTooLargeFailure(60_000, 10);

      // Assert
      expect([failure.files, failure.bytes]).toEqual([60_000, 10]);
    });
  });
});
