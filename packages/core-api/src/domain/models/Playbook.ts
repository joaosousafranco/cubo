import type { PlaybookFloors, PlaybookStep } from '@cubo/contract/kernel/Playbooks';

export const MAX_PLAYBOOK_TEXT = 50_000;
/** The longest id (a PLAYBOOK.md's `name`). */
export const MAX_PLAYBOOK_ID = 64;
/** The longest title, of a playbook and of each of its steps. */
export const MAX_PLAYBOOK_TITLE = 60;
export const MAX_PLAYBOOK_DESCRIPTION = 300;
/** The longest gate: a check's title. */
export const MAX_PLAYBOOK_GATE = 80;
/** How many times a failing gate sends work back when the playbook does not say. */
export const DEFAULT_SEND_BACKS = 2;
/** How much of what the person before said the next one reads. */
export const MAX_HANDOVER = 4000;
/**
 * A way of working named once, kept in the library as a `PLAYBOOK.md`: its steps, who does each (an agent type, or you),
 * what must be true to move on (a gate: a check from the floor's rules), and how many times a failing gate sends the work
 * back before it comes to you.
 */
export type Playbook = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly floors: PlaybookFloors;
  /** How many times a failing gate sends work back before it comes to you. */
  readonly sendBack: number;
  readonly steps: readonly PlaybookStep[];
  /** The whole PLAYBOOK.md, as written. */
  readonly text: string;
  readonly builtIn: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type PlaybookManifest = Pick<
  Playbook,
  'id' | 'title' | 'description' | 'floors' | 'sendBack' | 'steps'
>;
/** What the user picks to have the office choose the playbook for a new task, or none. */
export const AUTO_PLAYBOOK = 'auto';
