import type { PermissionReview, ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { useTranslation } from 'react-i18next';

import { Quoted } from './Quoted';

/** What Cubo says of each way a check comes to no verdict: a cause without words does not compile. */
const CAUSES = {
  timeout: 'ruleReview.cause.timeout',
  cancelled: 'ruleReview.cause.cancelled',
  error: 'ruleReview.cause.error',
  'sign-in': 'ruleReview.cause.signIn',
  unreadable: 'ruleReview.cause.unreadable',
  budget: 'ruleReview.cause.budget',
  'too-long': 'ruleReview.cause.tooLong',
  missing: 'ruleReview.cause.missing',
  hidden: 'ruleReview.cause.hidden',
  harness: 'ruleReview.cause.harness',
  'web-action': 'ruleReview.cause.webAction',
  changed: 'ruleReview.cause.changed',
  unclear: 'ruleReview.cause.unclear',
  invisible: 'ruleReview.cause.invisible',
  password: 'ruleReview.cause.password',
} as const satisfies Record<ReviewFailureCause, string>;

const VERDICTS = {
  none: 'ruleReview.verdict.none',
  ask: 'ruleReview.verdict.ask',
  block: 'ruleReview.verdict.block',
} as const;

/** What a check came to: the verdict, the rule named and the reviewer's words, or why it could not decide. */
export function RuleReviewNote({ review, rule }: { review: PermissionReview; rule?: string }) {
  const { t } = useTranslation();
  const { verdict, cause, reason, reasonWithheld, mayApply, unchecked } = review;
  const named = verdict === 'ask' || verdict === 'block' ? rule : undefined;
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">
        {verdict === 'failed'
          ? `${t('ruleReview.couldNotDecide')} ${t(CAUSES[cause ?? 'error'])}`
          : t(VERDICTS[verdict])}
      </p>
      {named !== undefined && (
        <p>
          {t('ruleReview.yourRule')} <Quoted text={named} />
        </p>
      )}
      {reason && (
        <p>
          {t('ruleReview.reviewerWrote')} <Quoted text={reason} />
        </p>
      )}
      {reasonWithheld && <p>{t('ruleReview.reasonWithheld')}</p>}
      {[...new Set(mayApply)].map((sentence) => (
        <p key={sentence}>
          {t('ruleReview.mayApply')} <Quoted text={sentence} />
        </p>
      ))}
      {unchecked && (
        <div>
          <p>{t('ruleReview.unchecked')}</p>
          <ul aria-label={t('ruleReview.unchecked')} className="list-disc pl-5">
            {[...new Set(unchecked)].map((sentence) => (
              <li key={sentence}>
                <Quoted text={sentence} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
