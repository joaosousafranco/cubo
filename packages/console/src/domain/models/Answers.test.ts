import { Answers } from './Answers';

describe('Answers', () => {
  const answers = new Answers();

  describe('replyText', () => {
    it('writes each question with its answer', () => {
      // Act
      const text = answers.replyText([
        { question: 'Update the docs too?', answer: 'Yes' },
        { question: 'Which database?', answer: 'Postgres' },
      ]);

      // Assert
      expect(text).toBe('Update the docs too?\n→ Yes\n\nWhich database?\n→ Postgres');
    });
  });
});
