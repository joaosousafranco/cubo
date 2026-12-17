import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { trimChars } from './OracleText';

/** How much of the end of a reply the office reads: where an agent asks the user something. */
export const READ_CHARS = 6000;

/** The most questions a reply gets. */
export const MAX_QUESTIONS = 8;

/** The most answers the office offers for one question. */
export const MAX_OPTIONS = 4;

/** The mark the office's model puts before the answer a reply recommends: the same in every language. */
export const RECOMMENDED_MARK = '[recommended]';

/** A tag a model may copy from the reply onto the recommended answer, which the label never shows. */
const COPIED_TAG = /\s*\((?:recommended|recomendad[oa])\)$/i;

/**
 * A question an agent's reply asks the user, with the short answers it names, if any (none for an open question), and
 * the one of them the reply recommends, when it said so.
 */
export type ReplyQuestion = {
  readonly text: string;
  readonly options: readonly string[];
  readonly recommended?: string;
};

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
      'the one it assumes first; for a yes-or-no question list its two answers in the reply\'s language ("Yes | No", ' +
      '"Sim | Não"); for an open question, one with no short answers, list none. The user can always give an answer of ' +
      'their own, so never list "other".',
    'When the reply says explicitly which answer it recommends ("(Recommended)", "I recommend…", "my suggestion is…", ' +
      `in any language), put ${RECOMMENDED_MARK} before it, as: ask: <question> | ${RECOMMENDED_MARK} <answer> | ` +
      '<answer>. Mark at most one answer per question, and none when the reply recommends none. Answer nothing else.',
  ].join('\n');
}

/** The questions in the model's answer: none when it said so, or wrote no question the office can read. */
export function parseTurnReading(answer: string): ReplyQuestion[] {
  return answer
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.toLowerCase().startsWith('ask:'))
    .map((line) => {
      const [question = '', ...parts] = line.slice('ask:'.length).split('|').map(clean);
      const answers = parts.map(readAnswer).filter((answer) => answer.text.length > 0);
      const options = [...new Set(answers.map((answer) => answer.text))];
      const recommended = answers.find((answer) => answer.marked)?.text;
      return { text: question, ...withinLimit(options, recommended) };
    })
    .filter((question) => question.text.length > 0)
    .slice(0, MAX_QUESTIONS);
}

function clean(part: string): string {
  return trimChars(part.trim(), '"*`');
}

/** One answer the model listed: its label without the mark or a copied tag, and whether it carried the mark. */
function readAnswer(part: string): { readonly text: string; readonly marked: boolean } {
  const marked = part.toLowerCase().startsWith(RECOMMENDED_MARK);
  const text = clean(marked ? part.slice(RECOMMENDED_MARK.length) : part);
  return { text: clean(text.replace(COPIED_TAG, '')), marked };
}

/**
 * The answers the office shows for a question, at most {@link MAX_OPTIONS}, keeping the recommended one in place of the
 * last when it falls past them; a recommendation that names none of the answers is dropped.
 */
export function withinLimit(
  options: readonly string[],
  recommended: string | undefined,
  max = MAX_OPTIONS,
): { readonly options: string[]; readonly recommended?: string } {
  const shown = options.slice(0, max);
  if (recommended === undefined || !options.includes(recommended)) return { options: shown };
  if (shown.includes(recommended)) return { options: shown, recommended };
  return { options: [...shown.slice(0, max - 1), recommended], recommended };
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
