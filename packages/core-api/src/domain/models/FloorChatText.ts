import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { CHAT_TEXT_MAX, CHAT_TITLE_MAX } from './FloorChat';
import { InvalidChatMessageFailure } from './InvalidChatMessageFailure';

/** A floor chat's title and the text of its messages. */
@Injectable()
export class FloorChatText {
  /** The title a chat takes from its first message: the first line, at most `CHAT_TITLE_MAX` characters. */
  chatTitleFrom(text: string): string {
    const line =
      text
        .split('\n')
        .map((each) => each.trim())
        .find(Boolean) ?? '';
    if (line.length <= CHAT_TITLE_MAX) return line || 'New chat';
    return `${line.slice(0, CHAT_TITLE_MAX - 3).trimEnd()}...`;
  }

  /** A message to a chat, trimmed: something to send, and not too long. */
  chatText(raw: string): Result<string, InvalidChatMessageFailure> {
    const text = raw.trim();
    if (text.length === 0) return Fail(new InvalidChatMessageFailure('Write something to send.'));
    if (text.length > CHAT_TEXT_MAX) {
      return Fail(new InvalidChatMessageFailure(`Write at most ${CHAT_TEXT_MAX} characters.`));
    }
    return Ok(text);
  }
}
