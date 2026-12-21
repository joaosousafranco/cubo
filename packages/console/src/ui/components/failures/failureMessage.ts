import type { FailureView } from '@cubo/contract/contract/Commands';
import type { TFunction } from 'i18next';

import { en } from '../../i18n/en';

type FailureKey = keyof typeof en.failures;

/** The plural suffixes i18next adds to a key; a failure with words only for a count is known by its plain name. */
const PLURALS = ['_one', '_other'] as const;
type WithoutPlural<Key> = Key extends `${infer Name}${(typeof PLURALS)[number]}` ? Name : Key;
type FailureName = FailureKey | WithoutPlural<FailureKey>;

const isKnown = (name: string): name is FailureName =>
  ['', ...PLURALS].some((suffix) => Object.hasOwn(en.failures, `${name}${suffix}`));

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
