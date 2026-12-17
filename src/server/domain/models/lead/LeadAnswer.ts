import { clip, trimChars } from '../oracle/OracleText';
import { type ReplyQuestion, withinLimit } from '../oracle/TurnReading';

/** How much of a person's last reply the lead reads. */
export const LEAD_READS_CHARS = 3000;

/** How much of its own agent type's instructions the lead brings to a question. */
export const LEAD_BRIEF_CHARS = 1500;

/** The most times in a row a lead answers one task's questions before they go to the user anyway. */
export const MAX_ANSWERS_IN_A_ROW = 3;

/** The longest rule title the lead's proposal gets. */
const RULE_TITLE_CHARS = 60;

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

/** The question the lead's model is asked about a person's questions. */
export function leadAnswerInstruction(question: LeadQuestion): string {
  const { lead, floorName, person, task, reply, questions, instructions } = question;
  const end = reply.trim().length > LEAD_READS_CHARS ? `…${reply.trim().slice(-LEAD_READS_CHARS)}` : reply.trim();
  const brief = lead.instructions?.trim()
    ? [`Your own way of working:\n${clip(lead.instructions, LEAD_BRIEF_CHARS)}`]
    : [];
  const rules =
    instructions.length > 0 ? [`The floor's instructions:\n${instructions.map((each) => `- ${each}`).join('\n')}`] : [];
  return [
    `You are ${lead.name}, the lead of the floor "${floorName}". ${LEAD_ROLE}`,
    ...brief,
    `${person.name}, a ${person.type} on your floor, works on the task "${task.title}":`,
    '<<<',
    clip(task.prompt),
    '>>>',
    'Their last turn ended asking:',
    questions.map((each, index) => `${index + 1}. ${each.text}`).join('\n'),
    'The end of their reply:',
    '<<<',
    end,
    '>>>',
    ...rules,
    'Answer a question only when the task, the reply or the floor’s instructions settle it, or when it asks how to do ' +
      'the work, which a lead decides. Leave to the user anything about what they want, the scope, money, deleting or ' +
      'publishing, access and secrets, and anything you are not sure of.',
    'Reply one line per question: "answer: <number> | <your short answer>" or "pass: <number>". When the same kind of ' +
      'question would keep coming back, you may add one line "rule: <an instruction for every task on this floor>"; ' +
      'the user decides on it. Reply nothing else.',
  ].join('\n');
}

/** The lead's answers, read from its model's lines; a question it did not answer stays the user's. */
export function parseLeadAnswer(answer: string, count: number): LeadAnswer {
  const answers: (string | undefined)[] = Array.from({ length: count }, () => undefined);
  let rule: LeadAnswer['rule'];
  for (const raw of answer.split('\n')) {
    const line = raw.trim();
    const lower = line.toLowerCase();
    if (lower.startsWith('answer:')) {
      const [number = '', ...rest] = line.slice('answer:'.length).split('|');
      const index = Number.parseInt(number.trim(), 10) - 1;
      const text = trimChars(rest.join('|').trim(), '"*`');
      if (index >= 0 && index < count && text) answers[index] = text;
    } else if (lower.startsWith('rule:') && !rule) {
      const text = trimChars(line.slice('rule:'.length).trim(), '"*`');
      if (text) rule = { title: clip(text, RULE_TITLE_CHARS), text };
    }
  }
  return { answers, ...(rule ? { rule } : {}) };
}

/** The message that carries the lead's answers to the person, one per question. */
export function leadAnswerMessage(
  leadName: string,
  questions: readonly ReplyQuestion[],
  answers: readonly string[],
): string {
  const lines = questions.map((question, index) => `${index + 1}. ${question.text}\n   → ${answers[index]}`);
  return [`[${leadName}, the floor lead, answers your questions]`, ...lines].join('\n');
}

/**
 * The questions for the user, each with the lead's suggestion first among its quick answers when it had one, keeping the
 * answer the agent recommended.
 */
export function withSuggestions(
  questions: readonly ReplyQuestion[],
  answers: readonly (string | undefined)[],
  maxOptions: number,
): ReplyQuestion[] {
  return questions.map((question, index) => {
    const suggested = answers[index];
    if (!suggested) return question;
    const options = [suggested, ...question.options.filter((option) => option !== suggested)];
    return { text: question.text, ...withinLimit(options, question.recommended, maxOptions) };
  });
}

/** How the triage question reads when the floor has a lead: the lead hands out the work. */
export function leadTriagePreface(leadName: string, floorName: string): string {
  return `You are ${leadName}, the lead of the floor "${floorName}", and you hand out its work. `;
}
