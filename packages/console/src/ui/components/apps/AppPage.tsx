import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { MAX_APP_INPUT } from '@cubo/contract/kernel/Apps';
import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Apps, STATE_MESSAGE } from '../../../domain/models/Apps';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { currentLanguage } from '../../i18n/i18n';
import { useRefusalText } from '../../pages/rules/refusalText';
import { useResolvedTheme } from '../../theme/ThemeContext';
import {
  APP_HEIGHT_STEP,
  APP_HEIGHTS,
  type AppPlace,
  appHeight,
  keptAppHeight,
  MIN_APP_HEIGHT,
  maxAppHeight,
  readAppHeights,
  withAppHeight,
} from './AppHeights';
import { HeightHandle } from './HeightHandle';

/**
 * An app's page in a sandbox: its scripts run, but it has no origin of its own and its policy lets it load nothing from the
 * network. It gets the app's state, read on its own when it opens and when it changes, with a "cubo:state" message ({ state, running, language: 'en' | 'pt', theme: 'light' | 'dark' }, sent again when any of them changes, and when a run of the app ends), and asks for a command with "cubo:run"; only the
 * commands the user switched on run, and an input that may not reach a command is refused where the reader sees it. What a
 * page asks for is never marked as the person's click, so the office reads the limits first; a run it refuses is said over
 * the top of the page, where it moves nothing: a page cannot choose when what is under it shifts beneath a click. The
 * person drags it to the height they want, kept for the app in that place.
 */
export function AppPage({
  app,
  floorId,
  place,
}: {
  app: AppView;
  floorId: string;
  place: AppPlace;
}) {
  const pageDocument = useInjection(PageDocument);
  const floorApps = useInjection(Apps);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const language = currentLanguage(i18n.language) === 'pt-PT' ? 'pt' : 'en';
  const theme = useResolvedTheme();
  const lastRun = app.runs.at(-1);
  const frame = useRef<HTMLIFrameElement>(null);
  const refusalText = useRefusalText();
  const shownOn = `${app.id}:${floorId}`;
  const [refused, setRefused] = useState<{
    readonly on: string;
    readonly command: string;
    readonly title: string;
    readonly refusal: CommandRefusal;
  }>();
  const { data: state } = useService(
    {
      service: async () =>
        app.stateMark?.at === undefined
          ? undefined
          : floorApps.readState((await run('apps.state', { appId: app.id, floorId }))[0]),
      staleData: true,
    },
    // A run that ends re-reads the state even when no state command printed it: what the command did may show in it.
    [run, app.id, floorId, app.stateMark?.at, lastRun?.at],
  );
  const [html, setHtml] = useState<string>();
  const [windowHeight, setWindowHeight] = useState(() => window.innerHeight);
  const preferences = useInjection(PreferencesService);
  const [kept, setKept] = useState(() => readAppHeights(preferences.recall(APP_HEIGHTS)));
  // While the handle is dragged, the height is only shown; it is kept in this browser once, when the drag ends.
  const [dragged, setDragged] = useState<number>();
  const height = dragged ?? keptAppHeight(kept, app.id, place, windowHeight);
  const keep = (to: number | undefined) => {
    const heights = withAppHeight(
      readAppHeights(preferences.recall(APP_HEIGHTS)),
      app.id,
      place,
      to,
    );
    preferences.remember(APP_HEIGHTS, JSON.stringify(heights));
    setKept(heights);
    setDragged(undefined);
  };

  useEffect(() => {
    const measure = () => setWindowHeight(window.innerHeight);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    let live = true;
    void run('apps.page', { appId: app.id }).then(([answer]) => {
      const page = floorApps.readPage(answer);
      if (live && page !== undefined) setHtml(page);
    });
    return () => {
      live = false;
    };
  }, [run, app.id]);

  const send = useCallback(() => {
    const page = frame.current?.contentWindow;
    if (page)
      page.postMessage(
        { type: STATE_MESSAGE, state: state ?? null, running: app.running, language, theme },
        '*',
      );
  }, [state, app.running, language, theme]);

  useEffect(send, [send]);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const request = floorApps.readRunRequest(event.data);
      const command = app.commands.find(
        (each) => each.name === request?.command && app.grants.commands.includes(each.name),
      );
      if (!request || !command) return;
      if ('refused' in request) {
        toast.error(
          t(`apps.inputRefused.${request.refused}`, { title: command.title, max: MAX_APP_INPUT }),
        );
        return;
      }
      void run('apps.run', { appId: app.id, ...request, floorId }).then(([answer, failure]) => {
        if (failure) return;
        const refusal = floorApps.readRefusal(answer);
        const { name, title } = command;
        setRefused((current) => {
          if (refusal) return { on: shownOn, command: name, title, refusal };
          return current?.command === name ? undefined : current;
        });
        // The office records and announces nothing for a repeat of a refusal, so the page is answered from here.
        if (refusal) send();
      });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [run, app.id, app.grants.commands, app.commands, floorId, shownOn, floorApps, send, t]);

  return (
    <div className="relative flex flex-col">
      <div className="relative">
        {html === undefined ? (
          <p style={{ height }} className="text-sm text-muted-foreground">
            {t('apps.loadingPage')}
          </p>
        ) : (
          <iframe
            ref={frame}
            title={t('apps.page', { title: app.title })}
            sandbox="allow-scripts"
            srcDoc={pageDocument.of(html)}
            onLoad={send}
            style={{ height }}
            className="block w-full rounded-md border bg-white"
          />
        )}
        {refused?.on === shownOn && (
          <div
            role="alert"
            className="absolute inset-x-2 top-2 flex max-h-[calc(100%-1rem)] items-start gap-2 overflow-y-auto rounded-md border border-destructive/40 bg-background px-3 py-2 text-sm shadow-md"
          >
            <p className="min-w-0 flex-1">
              {t('apps.pageRefused', { command: refused.title, why: refusalText(refused.refusal) })}
            </p>
            {/* The note covers the top of the page, whose own buttons may be there. */}
            <button
              type="button"
              aria-label={t('app.close')}
              onClick={() => setRefused(undefined)}
              className="shrink-0 cursor-pointer rounded-sm opacity-70 hover:opacity-100"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
      <HeightHandle
        label={t('apps.resize')}
        hint={t('apps.resizeHint')}
        height={height}
        min={MIN_APP_HEIGHT}
        max={maxAppHeight(windowHeight)}
        step={APP_HEIGHT_STEP}
        onDrag={(to) => setDragged(appHeight(to, window.innerHeight))}
        onResize={(to) => keep(appHeight(to, window.innerHeight))}
        onReset={() => keep(undefined)}
      />
    </div>
  );
}
