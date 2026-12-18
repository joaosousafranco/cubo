import { TestModels } from '../../../test/TestModels';
import { CHAT_TEXT_MAX } from './FloorChat';
import { InvalidChatMessageFailure } from './InvalidChatMessageFailure';

const models = new TestModels();

describe('FloorChatText', () => {
  describe('chatTitleFrom', () => {
    it.each([
      ['\n  How do refunds work?  \nAnd VAT?', 'How do refunds work?'],
      ['   \n ', 'New chat'],
      [`${'word '.repeat(20)}`, `${'word '.repeat(11).trimEnd()} wo...`],
    ])('names a chat that starts with %j as %j', (text, title) => {
      // Act
      const named = models.floorChatText.chatTitleFrom(text);

      // Assert
      expect({ named, length: named.length <= 60 }).toEqual({ named: title, length: true });
    });
  });

  describe('chatText', () => {
    it('trims a message', () => {
      // Act
      const [text] = models.floorChatText.chatText('  Hi there \n');

      // Assert
      expect(text).toBe('Hi there');
    });

    it.each([
      ['  ', 'Write something to send.'],
      ['x'.repeat(CHAT_TEXT_MAX + 1), `Write at most ${CHAT_TEXT_MAX} characters.`],
    ])('refuses %#', (raw, message) => {
      // Act
      const [, failure] = models.floorChatText.chatText(raw);

      // Assert
      expect(failure).toEqual(new InvalidChatMessageFailure(message));
    });
  });
});
