import { CheckCircle2, Play, Send, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { lastRun } from '../../domain/models/Apps';
import { agentTypeById } from '../../domain/models/Selectors';
import { startedTaskId } from '../../domain/models/Started';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import { Textarea } from '../components/primitives/textarea';
import type { AppPlace } from './AppHeights';
import { AppPage } from './AppPage';
import { useAppState } from './useAppState';

/** An app's commands on the floor it is used on: run each switched on, and see how its last run went. */
export function AppCommands({ app, floorId }: { app: AppView; floorId: string }) {
  const { t, i18n } = useTranslation();
  const run = useCommand();
  return (
    <ul aria-label={t('apps.commands')} className="flex flex-col gap-2">
      {app.commands.map((command) => {
        const last = lastRun(app, command.name);
        const on = app.grants.commands.includes(command.name);
        const running = app.running.includes(command.name);
        return (
          <li key={command.name} aria-label={command.title} className="flex flex-col gap-1 rounded-md border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{command.title}</span>
              <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{command.run}</code>
              {on ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={running}
                  onClick={() => void run('apps.run', { appId: app.id, command: command.name, floorId })}
                >
                  <Play />
                  {running ? t('apps.running') : t('apps.run')}
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">{t('apps.off')}</span>
              )}
            </div>
            {last ? (
              <details className="text-xs">
                <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                  {last.ok ? (
                    <CheckCircle2 className="size-3.5 text-success" aria-label={t('apps.ok')} />
                  ) : (
                    <XCircle className="size-3.5 text-destructive" aria-label={t('apps.failed')} />
                  )}
                  {t('apps.ran', {
                    when: new Date(last.at).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' }),
                    by: t(`apps.by.${last.by}`),
                  })}
                </summary>
                <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted p-2 font-mono whitespace-pre-wrap">
                  {last.output || t('review.noOutput')}
                </pre>
              </details>
            ) : (
              <span className="text-xs text-muted-foreground">{t('apps.never')}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Hands work that needs judgment to the app's lead, on the floor it is used on, and says which task it became. */
function AskLead({ app, floorId, onStarted }: { app: AppView; floorId: string; onStarted(taskId: string): void }) {
  const { t } = useTranslation();
  const run = useCommand();
  const type = agentTypeById(useSnapshot(), app.lead);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    const [answer] = await run('apps.ask', { appId: app.id, request, floorId });
    setBusy(false);
    const taskId = startedTaskId(answer);
    if (taskId) onStarted(taskId);
  };
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={t('apps.ask', { type: type?.title ?? app.lead })}
        placeholder={t('apps.ask', { type: type?.title ?? app.lead })}
        value={request}
        maxLength={4000}
        onChange={(event) => setRequest(event.target.value)}
        className="min-h-16"
      />
      <Button size="sm" className="self-end" disabled={busy || !request.trim()} onClick={() => void ask()}>
        <Send />
        {t('apps.askButton')}
      </Button>
    </div>
  );
}

/** The app's state on the floor as text, for an app that shows no page. */
function AppStateText({ app, floorId }: { app: AppView; floorId: string }) {
  const { t } = useTranslation();
  const state = useAppState(app, floorId);
  return (
    <section aria-label={t('apps.state')} className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{t('apps.state')}</h3>
      {state ? (
        <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
          {state}
        </pre>
      ) : (
        <p className="text-sm text-muted-foreground">{t('apps.noState')}</p>
      )}
    </section>
  );
}

/**
 * An app as it is on the floor it is used on: its page with its live state (or the state as text), its commands and
 * its lead. Asking the lead calls onStarted with the task it became.
 */
export function AppScreen({
  app,
  floorId,
  place,
  onStarted,
}: {
  app: AppView;
  floorId: string;
  place: AppPlace;
  onStarted(taskId: string): void;
}) {
  const page = app.grants.page && app.page !== undefined;
  return (
    <>
      {page ? <AppPage app={app} floorId={floorId} place={place} /> : <AppStateText app={app} floorId={floorId} />}
      {app.commands.length > 0 && <AppCommands app={app} floorId={floorId} />}
      {app.lead && app.grants.lead && <AskLead app={app} floorId={floorId} onStarted={onStarted} />}
    </>
  );
}
