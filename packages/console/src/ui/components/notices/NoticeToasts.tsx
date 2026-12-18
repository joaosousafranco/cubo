import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { type DrawerTarget, useDrawer } from '../../app/useDrawer';
import { noticeView } from './noticeView';

const TOAST_MS = 7000;
const FAILURE_MS = 10000;

/**
 * A toast only for a notice that needs a decision: someone waiting on you, or a task that failed. Everything else goes
 * quietly to the attention center. Opening a toast, or closing it, reads it; one that goes by itself stays unread there.
 */
export function NoticeToasts() {
  const attention = useInjection(Attention);
  const store = useInjection(OfficeStore);
  const selectors = useInjection(OfficeSelectors);
  const { run } = useInjection(OfficeStore);
  const { open } = useDrawer();
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const latest = useRef(snapshot);
  latest.current = snapshot;

  useEffect(
    () =>
      store.subscribeNotices((notice) => {
        if (!attention.isDecisionNotice(notice)) return;
        const view = noticeView(selectors, notice, latest.current, t);
        const read = () => void run('notices.markRead', { ids: [notice.id] });
        // The notice can come before the snapshot that holds its task: where it opens is worked out on the click.
        const openNow = (fallback: DrawerTarget) =>
          noticeView(selectors, notice, latest.current, t).open ?? fallback;
        const fallback = view.open;
        toast[view.tone](view.title, {
          id: notice.id,
          ...(view.detail ? { description: view.detail } : {}),
          duration: view.tone === 'error' ? FAILURE_MS : TOAST_MS,
          closeButton: true,
          onDismiss: read,
          ...(fallback
            ? {
                action: {
                  label: t('toast.open'),
                  onClick: () => {
                    read();
                    open(openNow(fallback));
                  },
                },
              }
            : {}),
        });
      }),
    [store, run, open, t],
  );

  return null;
}
