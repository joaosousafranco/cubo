import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { usePairingPrompt } from './usePairingPrompt';

/** Quiet, above the page, while the office does not hold this browser's key: approvals wait until it is paired again. */
export function PairAgainBanner() {
  const { t } = useTranslation();
  const { banner } = usePairingPrompt();
  if (!banner) return null;
  return (
    <p
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-2 bg-warning/20 py-1 text-xs"
    >
      <ShieldAlert aria-hidden className="size-3" />
      <strong className="font-medium">{t('pairing.again.banner')}</strong>
      <span aria-hidden>·</span>
      {t('pairing.again.how')}
    </p>
  );
}
