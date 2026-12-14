import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { pageDocument, readPage, readRunRequest, STATE_MESSAGE } from '../../domain/models/Apps';
import { useCommand } from '../app/OfficeHooks';
import {
  APP_HEIGHT_STEP,
  type AppPlace,
  appHeight,
  keptAppHeight,
  MIN_APP_HEIGHT,
  maxAppHeight,
  readAppHeights,
  withAppHeight,
  writeAppHeights,
} from './AppHeights';
import { HeightHandle } from './HeightHandle';
import { useAppState } from './useAppState';

/**
 * An app's page in a sandbox: its scripts run, but it has no origin of its own and its policy lets it load nothing from the
 * network. It gets the app's state, read on its own when it opens and when it changes, with a "cubo:state" message, and asks for a command with "cubo:run"; only the
 * commands the user switched on run. The person drags it to the height they want, kept for the app in that place.
 */
export function AppPage({ app, floorId, place }: { app: AppView; floorId: string; place: AppPlace }) {
  const { t } = useTranslation();
  const run = useCommand();
  const frame = useRef<HTMLIFrameElement>(null);
  const state = useAppState(app, floorId);
  const [html, setHtml] = useState<string>();
  const [windowHeight, setWindowHeight] = useState(() => window.innerHeight);
  const [kept, setKept] = useState(() => readAppHeights(localStorage));
  // While the handle is dragged, the height is only shown; it is kept in this browser once, when the drag ends.
  const [dragged, setDragged] = useState<number>();
  const height = dragged ?? keptAppHeight(kept, app.id, place, windowHeight);
  const keep = (to: number | undefined) => {
    const heights = withAppHeight(readAppHeights(localStorage), app.id, place, to);
    writeAppHeights(localStorage, heights);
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
      const page = readPage(answer);
      if (live && page !== undefined) setHtml(page);
    });
    return () => {
      live = false;
    };
  }, [run, app.id]);

  const send = useCallback(() => {
    const page = frame.current?.contentWindow;
    if (page) page.postMessage({ type: STATE_MESSAGE, state: state ?? null, running: app.running }, '*');
  }, [state, app.running]);

  useEffect(send, [send]);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const command = readRunRequest(event.data);
      if (command && app.grants.commands.includes(command)) {
        void run('apps.run', { appId: app.id, command, floorId });
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [run, app.id, app.grants.commands, floorId]);

  if (html === undefined) {
    return <p className="text-sm text-muted-foreground">{t('apps.loadingPage')}</p>;
  }
  return (
    <div className="relative flex flex-col">
      <iframe
        ref={frame}
        title={t('apps.page', { title: app.title })}
        sandbox="allow-scripts"
        srcDoc={pageDocument(html)}
        onLoad={send}
        style={{ height }}
        className="block w-full rounded-md border bg-white"
      />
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
