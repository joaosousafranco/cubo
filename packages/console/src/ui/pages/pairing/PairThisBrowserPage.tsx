import { useTranslation } from 'react-i18next';

import type { PairingOutcome } from '../../../domain/models/PairingOutcome';
import { CenteredMessage } from '../../app/shell/AppShell';

type PairThisBrowserPageProps = {
  /** Why this browser is not paired: a link opened that did not work says so; no link says how to get one. */
  readonly outcome: Exclude<PairingOutcome, 'paired'>;
};

/** What a browser shows until it is paired: how to open Cubo, which only the person who runs it can do. */
export function PairThisBrowserPage({ outcome }: PairThisBrowserPageProps) {
  const { t } = useTranslation();
  return (
    <CenteredMessage>
      <div className="max-w-md space-y-2">
        <h1 className="text-lg font-semibold text-foreground">{t('pairing.title')}</h1>
        <p>{t(`pairing.${outcome}`)}</p>
      </div>
    </CenteredMessage>
  );
}
