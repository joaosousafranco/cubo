import { CHAT_TEXT_MAX, chatText, chatTitleFrom } from './FloorChat';
import { InvalidChatMessageFailure } from './failures/InvalidChatMessageFailure';

describe('chatTitleFrom', () => {
  it.each([
    ['\n  How do refunds work?  \nAnd VAT?', 'How do refunds work?'],
    ['   \n ', 'New chat'],
    [`${'word '.repeat(20)}`, `${'word '.repeat(11).trimEnd()} wo...`],
  ])('names a chat that starts with %j as %j', (text, title) => {
    // Act
    const named = chatTitleFrom(text);

    // Assert
    expect({ named, length: named.length <= 60 }).toEqual({ named: title, length: true });
  });
});

describe('chatText', () => {
  it('trims a message', () => {
    // Act
    const [text] = chatText('  Hi there \n');

    // Assert
    expect(text).toBe('Hi there');
  });

  it.each([
    ['  ', 'Write something to send.'],
    ['x'.repeat(CHAT_TEXT_MAX + 1), `Write at most ${CHAT_TEXT_MAX} characters.`],
  ])('refuses %#', (raw, message) => {
    // Act
    const [, failure] = chatText(raw);

    // Assert
    expect(failure).toEqual(new InvalidChatMessageFailure(message));
  });
});
