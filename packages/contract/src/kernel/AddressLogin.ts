/**
 * The username and password before the host of an address, its scheme, and any `view-source:` before it, kept as the
 * first group: a card never shows them.
 * Not of an address that runs or holds code or text, which is shown whole, nor of anything after the host.
 */
export const ADDRESS_LOGIN =
  /^((?:view-source:)*(?!(?:javascript|data):)[a-z][a-z\d+.-]*:\/\/)[^/?#\\]*@/i;
