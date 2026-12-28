/**
 * The username and password before the host of an address, its scheme kept as the first group: a card never shows them.
 * Not of an address that runs or holds code or text, which is shown whole, nor of anything after the host.
 */
export const ADDRESS_LOGIN = /^(?!(?:javascript|data):)([a-z][a-z\d+.-]*:\/\/)[^/?#\\]*@/i;
