import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { QUESTION_DECLINE } from '@cubo/contract/kernel/Questions';
import type { TFunction } from 'i18next';

type AnswerOption = PermissionRequestView['options'][number];

/**
 * An answer's label: the agent's own choices as it named them; the office's own Decline, which the office adds without
 * knowing the reader's language, in that language.
 */
export function answerLabel(t: TFunction, option: AnswerOption): string {
  return option.id === QUESTION_DECLINE ? t('drawer.decline') : option.name;
}
