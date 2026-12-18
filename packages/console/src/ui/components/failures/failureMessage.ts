import type { FailureView } from '@cubo/contract/contract/Commands';
import type { TFunction } from 'i18next';

import { en } from '../../i18n/en';

type FailureKey = keyof typeof en.failures;

const isKnown = (name: string): name is FailureKey => Object.hasOwn(en.failures, name);

/** The failure in the reader's words, filled in with what the server said about it. */
export function failureMessage(view: FailureView, t: TFunction): string {
  if (isKnown(view.name)) {
    // A failure that says why (`why`) picks the words for that reason, falling back on its general words.
    const context = typeof view.why === 'string' ? { context: view.why } : {};
    return t(`failures.${view.name}`, {
      ...view,
      ...context,
      interpolation: { escapeValue: false },
    });
  }
  const detail = view.message ?? view.reason;
  return typeof detail === 'string' && detail ? detail : t('failures.generic');
}
