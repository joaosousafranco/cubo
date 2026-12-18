import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

describe('WorktreeNames', () => {
  describe('slug', () => {
    it.each([
      ['Inês Carvalho', 'ines-carvalho'],
      ['  --Ada__Lovelace!! ', 'ada-lovelace'],
      ['A very long name that goes on and on', 'a-very-long-name-that-go'],
      ['abcdefghijklmnopqrstuvw-xyz', 'abcdefghijklmnopqrstuvw'],
      ['李', 'task'],
    ])('makes %j into %j', (text, expected) => {
      // Act
      const result = models.worktreeNames.slug(text);

      // Assert
      expect(result).toBe(expected);
    });
  });

  describe('worktreeName', () => {
    it('names the folder and the branch after the person and the end of the task’s id', () => {
      // Act
      const name = models.worktreeNames.worktreeName(
        'Inês',
        '0198c1d2-7f3a-7b9e-9e1f-3A4B5C6D7E8F',
      );

      // Assert
      expect(name).toEqual({ slug: 'ines-6d7e8f', branch: 'office/ines-6d7e8f' });
    });

    it('copes with an id without letters or digits', () => {
      // Act
      const name = models.worktreeNames.worktreeName('Ada', '---');

      // Assert
      expect(name).toEqual({ slug: 'ada-task', branch: 'office/ada-task' });
    });
  });
});
