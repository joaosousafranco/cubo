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

/**
 * The mark anywhere in an answer, or a run of it written twice or more, with a colon or dash after each and the spaces
 * around them. A colon or dash is taken before a space, the end, or the next mark or tag, so a run joined by one, as in
 * `[recommended]:(Recommended)`, is taken whole. A run of spaces is only tried from its start, `(?<!\s)`, so a long run
 * costs linear time, not quadratic.
 */
const MARK = /(?<!\s)(?:\s*\[recommended\](?:\s*[:\-–—](?=[\s([]|$))?)+\s*/gi;

/** The tag a reply may write beside the answer it recommends, which a model may copy: in English and Portuguese. */
const TAG = String.raw`\((?:recommended|recomendad[oa])\)`;

/** The spaces and punctuation that may sit between, before and after the tags that close an answer. */
const CLOSING = String.raw`[\s.,;:!?]`;

/**
 * A copied tag, or a run of them, before an answer, with a colon or dash after each (taken as the mark's is), or after
 * it, with the spaces and punctuation around them. The reply said it, so it counts as a recommendation; the label
 * never shows it. The label is already trimmed. A closing run is only tried from its start, `(?<!CLOSING)(?<!TAG)`, never from a later tag or space
 * in it, so a long run of spaces, punctuation or tags costs linear time, not quadratic.
 */
const COPIED_TAG = new RegExp(
  String.raw`^(?:${TAG}(?:\s*[:\-–—](?=[\s([]|$))?\s*)+|(?<!${CLOSING})(?<!${TAG})(?:${CLOSING}*${TAG})+${CLOSING}*$`,
  'gi',
);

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
      'the one it assumes first; for a yes-or-no question list its two answers in the reply\'s language ("Yes, No", ' +
      '"Sim, Não"); for an open question, one with no short answers, list none. The user can always give an answer of ' +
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
      const first = new Map<string, string>();
      for (const answer of answers) if (!first.has(key(answer.text))) first.set(key(answer.text), answer.text);
      const marked = new Set(answers.filter((answer) => answer.marked).map((answer) => key(answer.text)));
      const recommended = [...first].filter(([answerKey]) => marked.has(answerKey)).map(([, text]) => text);
      return {
        text: question,
        ...withinLimit([...first.values()], recommended.length === 1 ? recommended[0] : undefined),
      };
    })
    .filter((question) => question.text.length > 0)
    .slice(0, MAX_QUESTIONS);
}

function clean(part: string): string {
  return trimChars(part.trim(), '"*`');
}

/** Answers that differ only in case are the same answer. */
function key(text: string): string {
  return text.toLowerCase();
}

/** One answer the model listed: its label without the mark or a copied tag, and whether it carried either. */
function readAnswer(part: string): { readonly text: string; readonly marked: boolean } {
  const unmarked = part.replace(MARK, ' ');
  const label = clean(unmarked);
  const untagged = label.replace(COPIED_TAG, '');
  return { text: clean(untagged), marked: unmarked !== part || untagged !== label };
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
