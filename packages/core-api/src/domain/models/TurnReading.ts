import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';

/** How much of the end of a reply the office reads: where an agent asks the user something. */
export const READ_CHARS = 6000;

/** The most questions a reply gets. */
export const MAX_QUESTIONS = 8;

/** The most answers the office offers for one question. */
export const MAX_OPTIONS = 4;

/** The mark the office's model puts before the answer a reply recommends: the same in every language. */
export const RECOMMENDED_MARK = '[recommended]';

/** The tag a reply may write beside the answer it recommends, which a model may copy: in English and Portuguese. */
const TAG = String.raw`\((?:recommended|recomendad[oa])\)`;

/** The mark or a copied tag: either one says which answer the reply recommends. */
const TOKEN = String.raw`(?:\[recommended\]|${TAG})`;

/**
 * A colon or dash after a mark or tag, with the spaces before it. It is taken only before a space, the end, or the next
 * mark or tag, so a run joined by one, as in `[recommended]:(Recommended)`, is taken whole, while the answer's own
 * dash, as in `[recommended]-(beta)`, stays.
 */
const JOINER = String.raw`\s*[:\-–—](?=\s|$|${TOKEN})`;

/**
 * The mark anywhere in an answer, or a run of it written twice or more, with a colon or dash after each and the spaces
 * around them. A run of spaces is only tried from its start, `(?<!\s)`, so a long run costs linear time, not quadratic.
 */
const MARK = new RegExp(String.raw`(?<!\s)(?:\s*\[recommended\](?:${JOINER})?)+\s*`, 'gi');

/** The spaces, punctuation and dashes that may sit between, before and after the marks and tags closing an answer. */
const CLOSING = String.raw`[\s.,;:!?\-–—]`;

/**
 * The marks and tags that close an answer, with the spaces, punctuation and dashes around them. What sits before the
 * first one is captured, so the end punctuation the reply wrote can stay. The label is already trimmed. A closing run
 * is only tried from its start, `(?<!CLOSING)(?<!TOKEN)`, never from a later token or space in it, so a long run of
 * spaces, punctuation or tokens costs linear time, not quadratic.
 */
const CLOSING_TOKENS = new RegExp(
  `(?<!${CLOSING})(?<!${TOKEN})(${CLOSING}*)${TOKEN}(?:${CLOSING}*${TOKEN})*${CLOSING}*$`,
  'gi',
);

/** A copied tag, or a run of them, that opens an answer, with a colon or dash after each and the spaces after them. */
const OPENING_TAGS = new RegExp(String.raw`^(?:${TAG}(?:${JOINER})?\s*)+`, 'gi');
/**
 * A question an agent's reply asks the user, with the short answers it names, if any (none for an open question), and
 * the one of them the reply recommends, when it said so.
 */
export type ReplyQuestion = {
  readonly text: string;
  readonly options: readonly string[];
  readonly recommended?: string;
};
/** The quotes, stars and backticks a model may wrap a question or an answer in. */
const WRAPPERS = '"*`';

/** Asks the office how a turn ended, and reads its answer and the agent's last reply. */
@Injectable()
export class TurnReading {
  constructor(private readonly oracleText: OracleText) {}

  /** The end punctuation the reply wrote right after its text: the start of what sat before the closing marks or tags. */
  private endPunctuation(_match: string, before: string): string {
    return before.replace(/[^.?!][\s\S]*$/, '');
  }

  /** What the office asks its model about the end of an agent's turn. */
  turnReadingInstruction(reply: string): string {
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
  parseTurnReading(answer: string): ReplyQuestion[] {
    return answer
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.toLowerCase().startsWith('ask:'))
      .map((line) => {
        const [question = '', ...parts] = line.slice('ask:'.length).split('|');
        const answers = parts
          .map((part) => this.readAnswer(this.clean(part), /^\s*["*`]/.test(part)))
          .filter((answer) => answer.text.length > 0);
        const first = new Map<string, string>();
        for (const answer of answers)
          if (!first.has(this.key(answer.text))) first.set(this.key(answer.text), answer.text);
        const marked = new Set(
          answers.filter((answer) => answer.marked).map((answer) => this.key(answer.text)),
        );
        const recommended = [...first]
          .filter(([answerKey]) => marked.has(answerKey))
          .map(([, text]) => text);
        return {
          text: this.clean(question),
          ...this.withinLimit(
            [...first.values()],
            recommended.length === 1 ? recommended[0] : undefined,
          ),
        };
      })
      .filter((question) => question.text.length > 0)
      .slice(0, MAX_QUESTIONS);
  }

  private clean(part: string): string {
    return this.oracleText.trimChars(part.trim(), WRAPPERS);
  }

  /**
   * An answer the model wrapped, as in `` `Yes`? ``, without the wrapping before the end punctuation it keeps. An answer
   * that did not open wrapped keeps its text, as in `Buy a 5"?`. A loop, not a pattern, so a long run costs linear time.
   */
  private unwrap(text: string, opened: boolean): string {
    if (!opened) return text;
    let end = text.length;
    while (end > 0 && '.?!'.includes(text[end - 1]!)) end -= 1;
    return this.oracleText.trimChars(text.slice(0, end), WRAPPERS) + text.slice(end);
  }

  /** Answers that differ only in case are the same answer. */
  private key(text: string): string {
    return text.toLowerCase();
  }

  /**
   * One answer the model listed, cleaned once already so a space left between its wrapping is cleaned too: its label
   * without the mark or a copied tag, and whether it carried either. `opened` says whether the raw answer opened wrapped.
   */
  private readAnswer(
    part: string,
    opened: boolean,
  ): { readonly text: string; readonly marked: boolean } {
    const label = this.clean(part);
    const closed = label.replace(CLOSING_TOKENS, (_match, before) =>
      this.endPunctuation(_match, before),
    );
    const unmarked = this.clean(closed.replace(MARK, ' '));
    const untagged = unmarked.replace(OPENING_TAGS, '');
    return {
      text: this.unwrap(this.clean(untagged), opened),
      marked: closed !== label || unmarked !== this.clean(closed) || untagged !== unmarked,
    };
  }

  /**
   * The answers the office shows for a question, at most {@link MAX_OPTIONS}, keeping the recommended one in place of the
   * last when it falls past them; a recommendation that names none of the answers is dropped.
   */
  withinLimit(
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
  lastReply(entries: readonly TranscriptEntry[]): string {
    const start = entries.findLastIndex((entry) => entry.kind === 'user') + 1;
    return entries
      .slice(start)
      .flatMap((entry) => (entry.kind === 'agent' ? [entry.text.trim()] : []))
      .filter((text) => text.length > 0)
      .join('\n\n');
  }
}
