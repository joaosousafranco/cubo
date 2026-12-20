import type { Notice } from '@cubo/contract/contract/Notices';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { AlertTriangle, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDrawer } from '../../app/useDrawer';
import { type NoticeTone, type NoticeView, noticeView } from '../notices/noticeView';
import { Avatar } from '../people/Avatar';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';

const TONE_TEXT: Record<NoticeTone, string> = {
  info: '',
  success: '',
  warning: 'text-warning',
  error: 'text-destructive',
};

/** How soon a notice needs reading: failures first, then warnings, then the rest. */
const URGENCY: Record<NoticeTone, number> = { error: 0, warning: 1, info: 2, success: 2 };

type Listed = { readonly notice: Notice; readonly view: NoticeView };

const newestFirst = (a: Listed, b: Listed) => b.notice.at.localeCompare(a.notice.at);

/** Unread notices first, the most urgent on top, each kind newest first; then the read ones, newest first. */
export function inOrder(listed: readonly Listed[]): readonly Listed[] {
  const unread = listed
    .filter((each) => !each.notice.read)
    .sort((a, b) => URGENCY[a.view.tone] - URGENCY[b.view.tone] || newestFirst(a, b));
  const read = listed.filter((each) => each.notice.read).sort(newestFirst);
  return [...unread, ...read];
}

function when(at: string, language: string): string {
  return new Date(at).toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' });
}

function NoticeItem({
  notice,
  view,
  t,
  onOpened,
}: {
  notice: Notice;
  view: NoticeView;
  t: TFunction;
  onOpened: () => void;
}) {
  const { run } = useInjection(OfficeStore);
  const { open } = useDrawer();
  const { i18n } = useTranslation();
  const target = view.open;
  const Icon = view.tone === 'error' || view.tone === 'warning' ? AlertTriangle : Info;
  const read = () => void run('notices.markRead', { ids: [notice.id] });
  return (
    <li
      className={cn(
        'flex gap-3 border-b px-4 py-2.5 last:border-b-0',
        !notice.read && 'bg-accent/40',
      )}
    >
      {view.person ? (
        <Avatar look={view.person.look} name={view.person.name} size={32} />
      ) : (
        <Icon
          className={cn('mt-1 size-5 shrink-0 text-muted-foreground', TONE_TEXT[view.tone])}
          aria-hidden
        />
      )}
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', TONE_TEXT[view.tone])}>{view.title}</p>
        {view.detail && <p className="text-xs break-words text-muted-foreground">{view.detail}</p>}
        <div className="mt-1.5 flex items-center gap-2">
          <time className="text-xs text-muted-foreground" dateTime={notice.at}>
            {when(notice.at, i18n.language)}
          </time>
          {view.tag && (
            <span className="rounded-full bg-primary/15 px-2 text-[11px] text-brand">
              {view.tag}
            </span>
          )}
          <span className="ml-auto flex gap-1">
            {view.link && (
              <Button variant="secondary" size="sm" asChild>
                <Link
                  to={view.link}
                  onClick={() => {
                    read();
                    onOpened();
                  }}
                >
                  {t('toast.openSpec')}
                </Link>
              </Button>
            )}
            {target && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  read();
                  onOpened();
                  open(target);
                }}
              >
                {t('toast.open')}
              </Button>
            )}
            {!notice.read && (
              <Button variant="ghost" size="sm" onClick={read}>
                {t('notifications.markRead')}
              </Button>
            )}
          </span>
        </div>
      </div>
      {!notice.read && (
        <span
          role="img"
          className="mt-2 size-2 shrink-0 rounded-full bg-primary"
          aria-label={t('notifications.new')}
        />
      )}
    </li>
  );
}

/** Notices to read later, unread first; each opens what it is about, and they can be read or cleared all at once. */
export function NoticeList({
  notices,
  empty,
  label,
  onOpened,
}: {
  notices: readonly Notice[];
  empty: string;
  label: string;
  onOpened: () => void;
}) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const selectors = useInjection(OfficeSelectors);
  const listed = inOrder(
    notices.map((notice) => ({ notice, view: noticeView(selectors, notice, snapshot, t) })),
  );
  const unread = notices.filter((notice) => !notice.read);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-end gap-1 border-b px-4 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          disabled={unread.length === 0}
          onClick={() => void run('notices.markRead', { ids: unread.map((notice) => notice.id) })}
        >
          {t('notifications.readAll')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={notices.every((notice) => !notice.read)}
          onClick={() => void run('notices.clearRead', {})}
        >
          {t('notifications.clearRead')}
        </Button>
      </div>
      {notices.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul aria-label={label} className="min-h-0 flex-1 overflow-y-auto">
          {listed.map(({ notice, view }) => (
            <NoticeItem key={notice.id} notice={notice} view={view} t={t} onOpened={onOpened} />
          ))}
        </ul>
      )}
    </div>
  );
}
