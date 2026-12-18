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
