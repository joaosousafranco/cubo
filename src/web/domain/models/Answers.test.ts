import { replyText } from './Answers';

describe('replyText', () => {
  it('writes each question with its answer', () => {
    // Act
    const text = replyText([
      { question: 'Update the docs too?', answer: 'Yes' },
      { question: 'Which database?', answer: 'Postgres' },
    ]);

    // Assert
    expect(text).toBe('Update the docs too?\n→ Yes\n\nWhich database?\n→ Postgres');
  });
});
