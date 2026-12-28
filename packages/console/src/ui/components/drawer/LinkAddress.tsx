import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

/** Where the link an action would follow really goes, on a line of its own that no page's words are part of. */
export function LinkAddress({ address }: { address: string }) {
  const { t } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  return (
    <p className="max-h-24 overflow-auto text-xs break-all">
      <span className="font-medium">{t('drawer.linkAddress')}</span>{' '}
      <bdi className="font-mono">{texts.writtenOut(address)}</bdi>
    </p>
  );
}
