import { Bot, FlaskConical, MonitorPlay, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { BrowserTabView } from '#shared/contract/OfficeSnapshot';

import { cn } from '../components/primitives/utils';

/** A side pane tab's opener, and for a browser tab, the agent's Playwright browser it is a page of. */
export type TabOrigin = Pick<BrowserTabView, 'openedBy'> & { readonly from?: BrowserTabView['from'] };

const ICON = { testBrowser: MonitorPlay, testRun: FlaskConical } as const;

/** The tag on a side pane tab: who uses it, the agent's name or you, so several agents' tabs tell apart at a glance. */
export function OpenerTag({ origin }: { origin: TabOrigin }) {
  const { t } = useTranslation();
  const { openedBy, from } = origin;
  const agent = openedBy.kind === 'agent';
  const name = agent ? openedBy.name : t('dock.tag.you');
  const Icon = from ? ICON[from] : agent ? Bot : User;
  return (
    // The tab's title already says who opened it, for those who do not see the tag.
    <span
      aria-hidden
      data-opener={agent ? 'agent' : 'you'}
      title={from ? t(`dock.tag.${from}`, { name }) : undefined}
      className={cn(
        'flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium [&_svg]:size-3',
        agent ? 'bg-primary/10 text-brand' : 'bg-muted text-muted-foreground',
      )}
    >
      <Icon aria-hidden />
      <span className="max-w-24 truncate">{name}</span>
    </span>
  );
}
