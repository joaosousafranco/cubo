import { QUESTION_DECLINE } from './Questions';

describe('Questions', () => {
  it('keeps the id of the office’s own Decline, which the console names in the reader’s language', () => {
    // Assert
    expect(QUESTION_DECLINE).toBe('office:decline');
  });
});
