/** What a page may load: nothing from the network, only what it carries inline. */
export const PAGE_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'";

/** A page the office shows, made safe to show. */
export class PageDocument {
  /**
   * The page as the office shows it: with a policy that lets it load nothing from the network, put first in its head so it
   * holds before any of its scripts run.
   */
  of(html: string): string {
    const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`;
    const head = /<head(\s[^>]*)?>/i.exec(html);
    if (head)
      return `${html.slice(0, head.index + head[0].length)}${meta}${html.slice(head.index + head[0].length)}`;
    const root = /<html(\s[^>]*)?>/i.exec(html);
    if (root)
      return `${html.slice(0, root.index + root[0].length)}<head>${meta}</head>${html.slice(root.index + root[0].length)}`;
    const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
    const at = doctype ? doctype[0].length : 0;
    return `${html.slice(0, at)}<head>${meta}</head>${html.slice(at)}`;
  }
}
