import { useInjection } from '@jsfsi-core/ts-react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useOfficeSelector } from '../../app/OfficeHooks';

/** How long after the last check the announcement stays, so that requests close together are announced once. */
export const CHECKING_SETTLE_MS = 10_000;

/** Counts a part of the page in while it shows a check under way; what it returns counts it out. */
const ShowingContext = createContext<(() => () => void) | undefined>(undefined);

/** Has a check under way announced for as long as the part that asks shows it. */
export function useAnnounceChecking(shown: boolean) {
  const show = useContext(ShowingContext)!;
  useEffect(() => (shown ? show() : undefined), [shown, show]);
}

/**
 * The one place that tells a screen reader the rule reviewer is reading requests, for the tasks on screen; it shows
 * nothing. It stands outside every drawer, so what it says is heard with one open.
 */
export function CheckingRulesAnnouncer({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeSelector(
    ({ snapshot }) => snapshot !== undefined && rules.inForce(snapshot),
  );
  const [showing, setShowing] = useState(0);
  const show = useCallback(() => {
    setShowing((count) => count + 1);
    return () => setShowing((count) => count - 1);
  }, []);
  const checking = showing > 0;
  const [settling, setSettling] = useState(false);
  useEffect(() => {
    if (checking) return setSettling(true);
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), CHECKING_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [checking, settling]);
  return (
    <ShowingContext.Provider value={show}>
      {/* There before it has anything to say, so that a screen reader hears it. */}
      {inForce && (
        <p role="status" aria-live="polite" className="sr-only">
          {(checking || settling) && t('ruleReview.checking')}
        </p>
      )}
      {children}
    </ShowingContext.Provider>
  );
}
