import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { InvalidChatMessageFailure } from './failures/InvalidChatMessageFailure';

/**
 * A conversation about a floor, held without a task: to brainstorm, explore ideas and ask questions. The office keeps
 * its title, its agent's session and what was said.
 */
export type FloorChat = {
  readonly id: string;
  readonly floorId: string;
  readonly title: string;
  /** Someone the user asks about their work, from their card; a chat about the floor otherwise. */
  readonly staffId?: string;
  readonly sessionId?: string;
  readonly startedAt: string;
  readonly updatedAt: string;
};

export const CHAT_TITLE_MAX = 60;
export const CHAT_TEXT_MAX = 16_000;

/** The title a chat takes from its first message: the first line, at most `CHAT_TITLE_MAX` characters. */
export function chatTitleFrom(text: string): string {
  const line =
    text
      .split('\n')
      .map((each) => each.trim())
      .find(Boolean) ?? '';
  if (line.length <= CHAT_TITLE_MAX) return line || 'New chat';
  return `${line.slice(0, CHAT_TITLE_MAX - 3).trimEnd()}...`;
}

/** A message to a chat, trimmed: something to send, and not too long. */
export function chatText(raw: string): Result<string, InvalidChatMessageFailure> {
  const text = raw.trim();
  if (text.length === 0) return Fail(new InvalidChatMessageFailure('Write something to send.'));
  if (text.length > CHAT_TEXT_MAX) {
    return Fail(new InvalidChatMessageFailure(`Write at most ${CHAT_TEXT_MAX} characters.`));
  }
  return Ok(text);
}
