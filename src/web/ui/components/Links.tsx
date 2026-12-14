import type { MouseEvent, ReactNode } from 'react';
import { z } from 'zod';

import { useCommand } from '../app/OfficeHooks';
import { useCurrentFloor } from '../app/useCurrentFloor';
import { useOptionalDock } from '../dock/DockControl';

/** Opens a web address the reader clicked in some text. */
export type OpenLink = (url: string) => void;

const openedTab = z.object({ id: z.string() });

/**
 * The address a link in text may open: http(s), or one starting "www."; undefined for anything else (a file path, a
 * mailto:, a script), which stays plain text.
 */
export function webUrl(href: string | undefined): string | undefined {
  const text = (href ?? '').trim();
  const address = /^www\./i.test(text) ? `https://${text}` : text;
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
}

/**
 * How text opens its links: in a new tab of the floor's browser, shown in the dock, so the reader sees the page there
 * and stays signed in as they are in that browser. Undefined where there is no floor or dock.
 */
export function useOpenLink(): OpenLink | undefined {
  const dock = useOptionalDock();
  const floor = useCurrentFloor();
  const run = useCommand();
  const floorId = floor?.id;
  if (!dock || !floorId) return undefined;
  return (url) =>
    void run('browser.open', { floorId, url }).then(([tab, failure]) => {
      if (failure) return;
      const opened = openedTab.safeParse(tab);
      dock.chooseBrowserTab(opened.success ? opened.data.id : undefined);
      dock.change((now) => ({ ...now, open: true, pane: 'browser' }));
    });
}

/** A link in agent text: a web address opens in the floor's browser (a modified click still leaves the office). */
export function TextLink({ href, children }: { href: string | undefined; children?: ReactNode }) {
  const open = useOpenLink();
  const url = webUrl(href);
  if (!url) return <span>{children}</span>;
  const clicked = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!open || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(url);
  };
  return (
    <a
      href={url}
      title={url}
      target="_blank"
      rel="noreferrer"
      onClick={clicked}
      className="text-brand underline underline-offset-2"
    >
      {children}
    </a>
  );
}
