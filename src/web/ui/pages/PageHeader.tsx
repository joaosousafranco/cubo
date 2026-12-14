import type { ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';

/** A page's title, a line on what it shows, and its actions; `about` explains the page behind an info icon. */
export function PageHeader({
  title,
  subtitle,
  about,
  actions,
}: {
  title: string;
  subtitle?: string;
  about?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b px-4 py-4 sm:gap-4 sm:px-6">
      <div className="min-w-48 flex-1">
        <div className="flex items-center gap-1">
          <h1 className="text-xl font-semibold text-balance">{title}</h1>
          {about && <InfoTip topic={title}>{about}</InfoTip>}
        </div>
        {subtitle && <p className="text-sm text-pretty text-muted-foreground">{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}
