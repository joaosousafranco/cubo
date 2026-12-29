import { MAX_APP_INPUT } from '@cubo/contract/kernel/Apps';
import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps, STATE_MESSAGE } from '../../../domain/models/Apps';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { currentLanguage } from '../../i18n/i18n';
import { useRefusalText } from '../../pages/rules/refusalText';
import { useResolvedTheme } from '../../theme/ThemeContext';
import { raiseNotice } from '../failures/raiseNotice';
import {
  APP_HEIGHT_STEP,
  APP_HEIGHTS,
  type AppPlace,
  type AppRoom,
  chosenAppHeight,
  fittedHeight,
  heightWithin,
  readAppHeights,
  withAppHeight,
} from './AppHeights';
import { HeightHandle } from './HeightHandle';
import type { OpenApp } from './useOpenApp';

/**
 * An app's page in a sandbox: its scripts run, but it has no origin of its own and its policy lets it load nothing from the
 * network. It gets the app's state, read on its own when it opens and when it changes, with a "cubo:state" message ({ state, running, language: 'en' | 'pt', theme: 'light' | 'dark' }, sent again when any of them changes, and when a run of the app ends), and asks for a command with "cubo:run"; only the
 * commands the user switched on run, and an input that may not reach a command is refused where the reader sees it. What a
 * page asks for is never marked as the person's click, so the office reads the limits first; a run it refuses is said over
 * the top of the page, where it moves nothing: a page cannot choose when what is under it shifts beneath a click. The
 * person drags it to the height they want, kept for the app in that place.
 */
export function AppPage({
  open,
  floorId,
  place,
}: {
  open: OpenApp;
  floorId: string;
  place: AppPlace;
}) {
  const { app, html, runnable } = open;
  const pageDocument = useInjection(PageDocument);
  const floorApps = useInjection(Apps);
  const texts = useInjection(WrittenOutTexts);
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
  const [windowHeight, setWindowHeight] = useState(() => window.innerHeight);
  const preferences = useInjection(PreferencesService);
  const [kept, setKept] = useState(() => readAppHeights(preferences.recall(APP_HEIGHTS)));
  // While the handle is dragged, the height is only shown; it is kept in this browser once, when the drag ends.
  const [dragged, setDragged] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<AppRoom>();
  const chosen = dragged ?? chosenAppHeight(kept, app.id, place);
  const { height, min, max } = fittedHeight(chosen, place, windowHeight, room);
  // Nothing past what the handle gives: it would not be seen.
  const within = (to: number) => heightWithin(to, { min, max });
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

  // The screen around the page is as tall as its window or pane lets it be, whatever it holds.
  useLayoutEffect(() => {
    const own = box.current!;
    const screen = own.parentElement!;
    const measure = () => {
      const handle = own.querySelector<HTMLElement>('[role="separator"]')!;
      const gap = Number.parseFloat(getComputedStyle(screen).rowGap) || 0;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const free = screen.clientHeight - gap - handle.offsetHeight;
      // Nothing measured (not laid out yet) leaves the window as the limit.
      setRoom(screen.clientHeight > 0 ? { free, rem } : undefined);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(screen);
    return () => observer.disconnect();
  }, []);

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
        (each) => each.name === request?.command && runnable(each.name),
      );
      if (!request || !command) return;
      if ('refused' in request) {
        // One notice for each app: the latest words replace the ones there.
        raiseNotice(
          `app-input:${app.id}`,
          t(`apps.inputRefused.${request.refused}`, {
            title: texts.quotable(command.title),
            max: MAX_APP_INPUT,
          }),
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
  }, [run, app.id, app.commands, runnable, floorId, shownOn, floorApps, send, t, texts]);

  return (
    // The page may scroll every box around its frame, so none of them holds a Run button: see AppScreen. In a small window
    // the frame gives way to the commands.
    <div
      ref={box}
      data-chosen={chosen === undefined ? undefined : true}
      className="peer relative flex min-h-[min(6rem,12dvh)] flex-[0_1_auto] flex-col px-1"
    >
      <div className="relative flex min-h-0 flex-col">
        {html === undefined ? (
          <p style={{ height }} className="min-h-0 text-sm text-muted-foreground">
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
            className="block min-h-0 w-full rounded-md border bg-white"
          />
        )}
        {refused?.on === shownOn && (
          <div
            role="alert"
            className="absolute inset-x-2 top-2 flex max-h-[calc(100%-1rem)] items-start gap-2 overflow-y-auto rounded-md border border-destructive/40 bg-background px-3 py-2 text-sm shadow-md"
          >
            <p className="min-w-0 flex-1 break-words">
              {t('apps.pageRefused', {
                command: texts.quotable(refused.title),
                why: refusalText(refused.refusal),
              })}
            </p>
            {/* The note covers the top of the page, whose own buttons may be there. */}
            <button
              type="button"
              aria-label={t('apps.dismissNote')}
              onClick={() => {
                setRefused(undefined);
                // The button leaves with the note: the focus goes back to the page it was about.
                frame.current?.focus();
              }}
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm opacity-70 hover:opacity-100"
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
        min={min}
        max={max}
        step={APP_HEIGHT_STEP}
        onDrag={(to) => setDragged(within(to))}
        onResize={(to) => keep(within(to))}
        onReset={() => keep(undefined)}
      />
    </div>
  );
}
