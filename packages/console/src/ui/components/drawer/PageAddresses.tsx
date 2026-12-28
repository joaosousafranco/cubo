import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

/**
 * Where an action on a page would really go: the link it would follow and the address its form is sent to, each on a
 * line of its own that no page's words are part of.
 */
export function PageAddresses({ link, form }: { link?: string; form?: string }) {
  const { t } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  const addresses = [
    { key: 'link', label: t('drawer.linkAddress'), address: link },
    { key: 'form', label: t('drawer.formAddress'), address: form },
  ];
  return addresses.map(
    ({ key, label, address }) =>
      address && (
        <p key={key} className="max-h-24 overflow-auto text-xs break-all">
          <span className="font-medium">{label}</span>{' '}
          <bdi className="font-mono">{texts.writtenOut(address)}</bdi>
        </p>
      ),
  );
}
