import { Injectable } from '@nestjs/common';

/** A skill a registry page links to: `/<owner>/<repo>/<skill>` on the registry's own site. */
export type RegistryEntry = {
  /** The repository it comes from: `owner/repo`. */
  readonly source: string;
  readonly name: string;
};

const SEGMENT = '[A-Za-z0-9][A-Za-z0-9._-]*';
const HREF = /href\s*=\s*["']([^"']+)["']/gi;
const MAX_ENTRIES = 500;

/** Reads the skills a registry site's page lists. */
@Injectable()
export class RegistryPage {
  /** The hrefs of a page, as absolute addresses; ones that are not addresses are left out. */
  private links(html: string, pageUrl: string): URL[] {
    return [...html.matchAll(HREF)].flatMap((match) =>
      URL.canParse(match[1]!, pageUrl) ? [new URL(match[1]!, pageUrl)] : [],
    );
  }

  /**
   * The skills a registry page lists: its links to `/<owner>/<repo>/<skill>` on the page's own site, each once, in the
   * page's order.
   */
  registryEntries(html: string, pageUrl: string): readonly RegistryEntry[] {
    const site = new URL(pageUrl).origin;
    const shape = new RegExp(`^/(${SEGMENT})/(${SEGMENT})/(${SEGMENT})/?$`);
    const found = new Map<string, RegistryEntry>();
    for (const link of this.links(html, pageUrl)) {
      const parts = link.origin === site ? shape.exec(link.pathname) : null;
      if (!parts) continue;
      const source = `${parts[1]}/${parts[2]}`;
      found.set(`${source}/${parts[3]}`, { source, name: parts[3]! });
      if (found.size === MAX_ENTRIES) break;
    }
    return [...found.values()];
  }

  /**
   * The repository a skill's registry page links to for `source` (`owner/repo`): a link on another site whose path is
   * `/owner/repo`. Undefined when the page has none.
   */
  repositoryLink(html: string, pageUrl: string, source: string): string | undefined {
    const site = new URL(pageUrl).origin;
    const wanted = `/${source}`.toLowerCase();
    const link = this.links(html, pageUrl).find(
      (each) =>
        each.origin !== site &&
        /^https?:$/.test(each.protocol) &&
        each.pathname
          .replace(/\/$/, '')
          .replace(/\.git$/, '')
          .toLowerCase() === wanted,
    );
    return link ? `${link.origin}${link.pathname.replace(/\/$/, '')}` : undefined;
  }
}
