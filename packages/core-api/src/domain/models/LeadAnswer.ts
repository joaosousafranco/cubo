import type { ReplyQuestion } from './TurnReading';

/** How much of a person's last reply the lead reads. */
export const LEAD_READS_CHARS = 3000;

/** How much of its own agent type's instructions the lead brings to a question. */
export const LEAD_BRIEF_CHARS = 1500;

/** The most times in a row a lead answers one task's questions before they go to the user anyway. */
export const MAX_ANSWERS_IN_A_ROW = 3;
/** What the seat is for and what it may not do: the same in every question the lead answers and in its own tasks. */
export const LEAD_ROLE =
  'As the floor director you hand out the work, answer your people’s questions before they reach the user, and propose ' +
  'rules for the user’s OK. You cannot change rules or the floor’s autonomy, and you never decide for the user what ' +
  'they want.';

/** What the floor director's tasks start with: what the seat is for, and how to use the office's lead tools. */
export const DIRECTOR_SECTION = `## Your floor

You are the floor director. ${LEAD_ROLE}

- **The leads**: the people leading the floor's tasks. Their questions come to you before the user; answer what you can
  settle. \`leads_list\` shows their tasks, \`leads_message\` writes to one, \`leads_restart\` restarts a failed or stopped one.
- **The user's instructions** come to you first. Pass each one to the leads it concerns with \`leads_message\`. An
  instruction for every future task → propose it as a rule with \`rules_propose\`.
- **A lead that looks blocked**: the office tells you with a message that starts "[Office]". Look at it with
  \`leads_list\`, help it, and ask the user only what you cannot settle yourself.
- Sub-tasks are their leads' business: work through the lead, not around them.`;

export type LeadQuestion = {
  readonly lead: { readonly name: string; readonly instructions?: string | undefined };
  readonly floorName: string;
  readonly person: { readonly name: string; readonly type: string };
  readonly task: { readonly title: string; readonly prompt: string };
  readonly reply: string;
  readonly questions: readonly ReplyQuestion[];
  /** The floor's instructions for the task, as rules give them. */
  readonly instructions: readonly string[];
};

/** What the lead read from its model's answer: an answer per question it settles, and a rule it proposes, if any. */
export type LeadAnswer = {
  /** In the order of the questions: the lead's answer, or nothing when it leaves the question to the user. */
  readonly answers: readonly (string | undefined)[];
  readonly rule?: { readonly title: string; readonly text: string };
};
