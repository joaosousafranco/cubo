import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

import { cutText } from './cutText';

/** The most characters of an address a card shows; what is left off is counted. */
export const ADDRESS_MAX = 500;
/** A username and password in a web address: never shown. What is no web address, such as code, is shown whole. */
const LOGIN = /^((?:https?|ftp|wss?):\/\/)[^/?#\\]*@/i;

/**
 * What the office read of an action on a page: the page it is on, the link it would follow and the address its form is
 * sent to, each on a line of its own that no page's words are part of, and whether some of it could not be read.
 */
export function PageAddresses({
  page,
  link,
  form,
  unread,
}: {
  page?: string;
  link?: string;
  form?: string;
  unread?: boolean;
}) {
  const { t } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  const addresses = [
    { key: 'page', label: t('drawer.pageAddress'), address: page },
    { key: 'link', label: t('drawer.linkAddress'), address: link },
    { key: 'form', label: t('drawer.formAddress'), address: form },
  ];
  const shown = (read: string) => {
    // Gone before anything is cut, so the host is never pushed out of what is shown.
    const address = read.replace(LOGIN, '$1');
    if (address.length <= ADDRESS_MAX) return texts.writtenOut(address);
    return cutText(
      t,
      texts.writtenOut(address.slice(0, ADDRESS_MAX)),
      address.length - ADDRESS_MAX,
    );
  };
  return (
    <>
      {addresses.map(
        ({ key, label, address }) =>
          address && (
            <p key={key} className="max-h-24 overflow-auto text-xs break-all">
              <span className="font-medium">{label}</span>{' '}
              <bdi className="font-mono">{shown(address)}</bdi>
            </p>
          ),
      )}
      {unread && <p className="text-xs font-medium">{t('drawer.pageUnread')}</p>}
    </>
  );
}
