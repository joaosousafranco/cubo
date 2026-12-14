import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { trimChars } from './OracleText';

/** How much of the end of a reply the office reads: where an agent asks the user something. */
export const READ_CHARS = 6000;

/** The most questions a reply gets. */
export const MAX_QUESTIONS = 8;

/** The most answers the office offers for one question. */
export const MAX_OPTIONS = 4;

/** A question an agent's reply asks the user, with the short answers it names, if any. */
export type ReplyQuestion = { readonly text: string; readonly options: readonly string[] };

/** What the office asks its model about the end of an agent's turn. */
export function turnReadingInstruction(reply: string): string {
  const text = reply.trim();
  const end = text.length > READ_CHARS ? `…${text.slice(-READ_CHARS)}` : text;
  return [
    'An agent working for a user ended its turn with this reply:',
    '<<<',
    end,
    '>>>',
    'Does the reply ask the user to decide, answer or do something before the work can go on? A summary of finished work, ' +
      'or an offer the user can ignore, asks nothing.',
    'Answer "none" when it asks nothing. Otherwise answer one line per question it asks, at most ' +
      `${MAX_QUESTIONS}, each as: ask: <the question, short, in the reply's language> | <answer> | <answer>`,
    'Split a request that bundles several questions or assumptions to confirm into one line each: "answer the open ' +
      'questions" is not a question, each open question is.',
    `List up to ${MAX_OPTIONS} short answers: the choices the reply names, or else the answers it proposes or assumes, ` +
      'the one it assumes first; for a plain yes-or-no question list none. The user can always give an answer of their ' +
      'own, so never list "other". Answer nothing else.',
  ].join('\n');
}

/** The questions in the model's answer: none when it said so, or wrote no question the office can read. */
export function parseTurnReading(answer: string): ReplyQuestion[] {
  return answer
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.toLowerCase().startsWith('ask:'))
    .map((line) => {
      const [question = '', ...options] = line
        .slice('ask:'.length)
        .split('|')
        .map((part) => trimChars(part.trim(), '"*`'));
      return {
        text: question,
        options: [...new Set(options.filter((option) => option.length > 0))].slice(0, MAX_OPTIONS),
      };
    })
    .filter((question) => question.text.length > 0)
    .slice(0, MAX_QUESTIONS);
}

/** What the agent wrote in its last turn: its messages after the last message it was sent. */
export function lastReply(entries: readonly TranscriptEntry[]): string {
  const start = entries.findLastIndex((entry) => entry.kind === 'user') + 1;
  return entries
    .slice(start)
    .flatMap((entry) => (entry.kind === 'agent' ? [entry.text.trim()] : []))
    .filter((text) => text.length > 0)
    .join('\n\n');
}
