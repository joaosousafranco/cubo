import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { useInjection } from '@jsfsi-core/ts-react';
import { Eye, FlaskConical, Globe } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveBrowser } from '../dock/useLiveBrowser';

/**
 * The task's own test browser, live and watch only: what its agent's Playwright does, as it does it. It is watched
 * only while the tab shows it, at the size of the tab.
 */
export function TaskBrowser({ task }: { task: TaskView }) {
  const officeTools = useInjection(OfficeTools);
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { picture, page, ended } = useLiveBrowser(
    officeTools.testBrowserTabId(task.id),
    box,
    canvas,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex items-center gap-1.5 border-b px-5 py-1.5 text-xs text-muted-foreground">
        <Eye className="size-3.5" />
        {t('drawer.browser.watchOnly')}
      </p>
      {picture ? <AddressLine source={page?.source ?? 'browser'} url={page?.url} /> : null}
      <div
        ref={box}
        className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted/40"
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label={t('drawer.browser.picture')}
          className={picture ? 'size-full object-contain' : 'hidden'}
        />
        {picture ? null : (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {ended ? t('drawer.browser.none') : t('drawer.browser.waiting')}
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
