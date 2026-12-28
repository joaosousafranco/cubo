import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useOfficeSelector } from '../../app/OfficeHooks';

/** How long after the last check the announcement stays, so that requests close together are announced once. */
export const CHECKING_SETTLE_MS = 10_000;

/** The one place that tells a screen reader the rule reviewer is reading requests; it shows nothing. */
export function CheckingRulesAnnouncer() {
  const { t } = useTranslation();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeSelector(
    ({ snapshot }) => snapshot !== undefined && rules.inForce(snapshot),
  );
  const checking = useOfficeSelector(
    ({ snapshot }) => snapshot?.tasks.some((task) => task.checkingRules) ?? false,
  );
  const [settling, setSettling] = useState(false);
  useEffect(() => {
    if (checking) return setSettling(true);
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), CHECKING_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [checking, settling]);
  if (!inForce) return null;
  // There before it has anything to say, so that a screen reader hears it.
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {(checking || settling) && t('ruleReview.checking')}
    </p>
  );
}
