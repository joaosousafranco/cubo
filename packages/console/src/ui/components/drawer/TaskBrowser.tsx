import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { useInjection } from '@jsfsi-core/ts-react';
import { Eye, FlaskConical, Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BrowserFrameView } from '../../../domain/services/office-store/OfficeStore';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState } from '../../app/OfficeHooks';

/**
 * The task's own test browser, live and watch only: what its agent's Playwright does, as it does it. It is watched
 * only while the tab shows it, at the size of the tab.
 */
export function TaskBrowser({ task }: { task: TaskView }) {
  const officeTools = useInjection(OfficeTools);
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const online = useOfficeState().connection === 'online';
  const box = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<BrowserFrameView>();
  const [missing, setMissing] = useState(false);
  const taskId = task.id;

  useEffect(() => {
    const element = box.current;
    if (!element || !online) return;
    const stop = store.subscribeBrowser(officeTools.testBrowserTabId(taskId), setFrame);
    const width = Math.max(320, Math.round(element.clientWidth));
    const height = Math.max(240, Math.round(element.clientHeight));
    void store
      .command('tasks.watchBrowser', { taskId, width, height })
      .then(([, failure]) => setMissing(!!failure));
    return () => {
      stop();
      void store.command('tasks.unwatchBrowser', { taskId });
    };
  }, [store, officeTools, taskId, online]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex items-center gap-1.5 border-b px-5 py-1.5 text-xs text-muted-foreground">
        <Eye className="size-3.5" />
        {t('drawer.browser.watchOnly')}
      </p>
      {frame ? <AddressLine source={frame.source ?? 'browser'} url={frame.url} /> : null}
      <div
        ref={box}
        className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted/40"
      >
        {frame ? (
          <img
            src={`data:image/jpeg;base64,${frame.data}`}
            alt={t('drawer.browser.picture')}
            className="size-full object-contain"
          />
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {missing ? t('drawer.browser.none') : t('drawer.browser.waiting')}
          </p>
        )}
      </div>
    </div>
  );
}

/** Which browser the picture is of, and the address of its page. */
function AddressLine({ source, url }: { source: 'browser' | 'testRun'; url: string | undefined }) {
  const { t } = useTranslation();
  const Icon = source === 'testRun' ? FlaskConical : Globe;
  return (
    <div className="flex min-w-0 items-center gap-2 border-b px-5 py-1.5 text-xs">
      <span
        title={t(`drawer.browser.sourceHint.${source}`)}
        className={
          source === 'testRun'
            ? 'flex shrink-0 items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 font-medium text-brand'
            : 'flex shrink-0 items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 font-medium text-muted-foreground'
        }
      >
        <Icon className="size-3.5" aria-hidden />
        {t(`drawer.browser.source.${source}`)}
      </span>
      {url ? (
        <output
          aria-label={t('drawer.browser.address')}
          title={url}
          className="min-w-0 truncate text-muted-foreground"
        >
          {url}
        </output>
      ) : null}
    </div>
  );
}
