import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { QUESTION_DECLINE } from '@cubo/contract/kernel/Questions';
import type { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import type { TFunction } from 'i18next';

type AnswerOption = PermissionRequestView['options'][number];

/** What a harness calls a permission's answers when it says no more than the office does. */
const PLAIN_NAMES = { allow: ['allow'], deny: ['deny', 'reject'] } as const;

/** An answer as its button shows it: what it does, and the harness's own words where they say something else. */
export type AnswerLabel = { readonly label: string; readonly called?: string };

/**
 * A question's answers are the agent's own words, which are the answer; the office's own Decline, which the office adds
 * without knowing the reader's language, is in that language. A permission's answers say what they do in the office's
 * words, whatever the harness calls them, and the harness's name comes second when it says something else.
 */
export function answerLabel(
  t: TFunction,
  texts: WrittenOutTexts,
  question: boolean | undefined,
  option: AnswerOption,
): AnswerLabel {
  // The office's Decline is only on a question: a permission's ids are the harness's, and its words go by their kind.
  if (question) {
    const declines = option.id === QUESTION_DECLINE && option.kind === 'reject_once';
    return { label: declines ? t('drawer.decline') : texts.writtenOut(option.name) };
  }
  const answer = option.kind.startsWith('allow') ? 'allow' : 'deny';
  const label = t(`attention.${answer}`);
  const called = agentsName(t, texts, answer, option.name);
  return called === undefined ? { label } : { label, called };
}

/** The harness's name for an answer to a permission, written out, when it says something the office's word does not. */
export function agentsName(
  t: TFunction,
  texts: WrittenOutTexts,
  answer: keyof typeof PLAIN_NAMES,
  name: string,
): string | undefined {
  const said = name.trim().toLowerCase();
  const plainly = [t(`attention.${answer}`), ...PLAIN_NAMES[answer]];
  if (!said || plainly.some((plain) => plain.toLowerCase() === said)) return undefined;
  return texts.writtenOut(name);
}
