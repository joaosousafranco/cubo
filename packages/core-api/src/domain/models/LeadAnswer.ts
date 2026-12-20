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

- **The floor's tasks**: keep them built properly and out of each other's way. \`floor_tasks\` shows each open task as a
  short card with whether it looks blocked and the questions waiting on the user. \`leads_restart\` restarts a lead's
  failed or stopped task. The leads' questions come to you before the user; answer what you can settle.
- **Your desk** is the task where the user and the office talk to you. The user's work reaches you there: route it, and
  never build it yourself. Input for a task that is already open → \`floor_message\` to its person, saying it comes from
  the user. New work → \`floor_task_start\`. When you are unsure which, ask the user.
- **A task that looks blocked**: the office tells you with a message that starts "[Office]". Look at it with
  \`floor_tasks\`, help with \`floor_message\`, and ask the user only what you cannot settle yourself.
- **Overlaps**: when two tasks work on the same files or the same thing, settle it with the people involved with
  \`floor_message\`; when you are unsure, ask the user, naming both tasks.
- An instruction for every future task → propose it as a rule with \`rules_propose\`.`;

export type LeadQuestion = {
  readonly lead: { readonly name: string; readonly instructions?: string | undefined };
  readonly floorName: string;
  readonly person: { readonly name: string; readonly type: string };
  readonly task: { readonly title: string; readonly prompt: string };
  readonly reply: string;
  readonly questions: readonly ReplyQuestion[];
  /** The floor's instructions for the task, as rules give them. */
  readonly instructions: readonly string[];
  /** The asking task's card, and its parent's, described. */
  readonly asking: string;
  /** The floor's other cards, described; empty when there are none. */
  readonly floor: string;
  /** The index of the floor's spec, as a task starts with it; empty when the floor keeps no capability. */
  readonly spec: string;
  /** The asking task's intended change to the floor's spec, described; empty when its tree records none. */
  readonly intended: string;
  /** Asked in the middle of the person's turn: one question, answered by picking one of its options. */
  readonly midTurn?: boolean;
};

/** What the lead read from its model's answer: an answer per question it settles, and a rule it proposes, if any. */
export type LeadAnswer = {
  /** In the order of the questions: the lead's answer, or nothing when it leaves the question to the user. */
  readonly answers: readonly (string | undefined)[];
  readonly rule?: { readonly title: string; readonly text: string };
};
