import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { pageDocument, readPage, readRunRequest, STATE_MESSAGE } from '../../domain/models/Apps';
import { useCommand } from '../app/OfficeHooks';
import { cn } from '../components/primitives/utils';

/**
 * An app's page in a sandbox: its scripts run, but it has no origin of its own and its policy lets it load nothing from the
 * network. It gets the app's state with a "cubo:state" message, and asks for a command with "cubo:run"; only the
 * commands the user switched on run.
 */
export function AppPage({ app, floorId, className }: { app: AppView; floorId: string; className?: string }) {
  const { t } = useTranslation();
  const run = useCommand();
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState<string>();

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
    if (page) page.postMessage({ type: STATE_MESSAGE, state: app.state ?? null, running: app.running }, '*');
  }, [app.state, app.running]);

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
    <iframe
      ref={frame}
      title={t('apps.page', { title: app.title })}
      sandbox="allow-scripts"
      srcDoc={pageDocument(html)}
      onLoad={send}
      className={cn('w-full rounded-md border bg-white', className)}
    />
  );
}
