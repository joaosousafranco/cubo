import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { PERSON_RUN_MARK } from '@cubo/contract/kernel/Apps';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { CheckCircle2, Play, Send, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps } from '../../../domain/models/Apps';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { StartedTasks } from '../../../domain/models/StartedTasks';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useRefusalText } from '../../pages/rules/refusalText';
import { Button } from '../primitives/button';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';
import type { AppPlace } from './AppHeights';
import { AppPage } from './AppPage';

/** An app's commands on the floor it is used on: run each switched on, and see how its last run went. */
export function AppCommands({ app, floorId }: { app: AppView; floorId: string }) {
  const floorApps = useInjection(Apps);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const refusalText = useRefusalText();
  return (
    <ul aria-label={t('apps.commands')} className="flex flex-col gap-2">
      {app.commands.map((command) => {
        const last = floorApps.lastRun(app, command.name);
        const note = floorApps.noteText(last?.note);
        const on = app.grants.commands.includes(command.name);
        const running = app.running.includes(command.name);
        return (
          <li
            key={command.name}
            aria-label={command.title}
            className="flex flex-col gap-1 rounded-md border p-2"
          >
            {/* Each part keeps its size whatever a run does, so no run moves a Run button from under a click. */}
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium break-words">
                {command.title}
              </span>
              {on ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-28 shrink-0"
                  disabled={running}
                  onClick={() =>
                    void run('apps.run', {
                      appId: app.id,
                      command: command.name,
                      floorId,
                      mark: PERSON_RUN_MARK,
                    })
                  }
                >
                  <Play />
                  {running ? t('apps.running') : t('apps.run')}
                </Button>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground">{t('apps.off')}</span>
              )}
            </div>
            {/* In full: a line cut short would hide what Run starts. */}
            <code className="block text-xs break-all whitespace-pre-wrap text-muted-foreground">
              {command.run}
            </code>
            {last ? (
              <details className="text-xs">
                <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                  {last.ok ? (
                    <CheckCircle2
                      className="size-3.5 shrink-0 text-success"
                      aria-label={t('apps.ok')}
                    />
                  ) : (
                    <XCircle
                      className="size-3.5 shrink-0 text-destructive"
                      aria-label={t('apps.failed')}
                    />
                  )}
                  <span className="truncate">
                    {t('apps.ran', {
                      when: new Date(last.at).toLocaleString(i18n.language, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }),
                      by: t(`apps.by.${last.by}`),
                    })}
                  </span>
                </summary>
                <pre className="mt-1 h-40 overflow-auto rounded bg-muted p-2 font-mono whitespace-pre-wrap">
                  {last.refused ? refusalText(last.refused) : last.output || t('review.noOutput')}
                </pre>
              </details>
            ) : (
              <span className="text-xs text-muted-foreground">{t('apps.never')}</span>
            )}
            {(command.lead || note) && (
              <p data-note className="h-8 overflow-y-auto text-xs text-muted-foreground">
                {note && t(`apps.note.${note.kind}`, note.params)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Hands work that needs judgment to the app's lead, on the floor it is used on, and says which task it became. */
function AskLead({
  app,
  floorId,
  onStarted,
}: {
  app: AppView;
  floorId: string;
  onStarted(taskId: string): void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const startedTasks = useInjection(StartedTasks);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const type = selectors.agentTypeById(useSnapshot(), app.lead);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    const [answer] = await run('apps.ask', { appId: app.id, request, floorId });
    setBusy(false);
    const taskId = startedTasks.startedTaskId(answer);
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
      <Button
        size="sm"
        className="self-end"
        disabled={busy || !request.trim()}
        onClick={() => void ask()}
      >
        <Send />
        {t('apps.askButton')}
      </Button>
    </div>
  );
}

/** The app's state on the floor as text, for an app that shows no page. */
function AppStateText({ app, floorId }: { app: AppView; floorId: string }) {
  const { t } = useTranslation();
  // One height with or without a state, so a command printing one moves no Run button under it.
  const room = app.commands.some((command) => command.state) ? 'h-40' : undefined;
  return (
    <section aria-label={t('apps.state')} className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{t('apps.state')}</h3>
      {app.stateMark ? (
        <KeptState appId={app.id} floorId={floorId} at={app.stateMark.at} room={room} />
      ) : (
        <p className={cn('text-sm text-muted-foreground', room)}>{t('apps.noState')}</p>
      )}
    </section>
  );
}

/** The state the app keeps, read again each time it changes. */
function KeptState({
  appId,
  floorId,
  at,
  room,
}: {
  appId: string;
  floorId: string;
  at: string;
  room: string | undefined;
}) {
  const floorApps = useInjection(Apps);
  const { t } = useTranslation();
  const office = useInjection(OfficeStore);
  const { data: state } = useService(
    {
      service: async () =>
        floorApps.readState((await office.run('apps.state', { appId, floorId }))[0]),
      staleData: true,
    },
    [office.run, appId, floorId, at],
  );
  return state ? (
    <pre
      className={cn(
        'max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap',
        room,
      )}
    >
      {state}
    </pre>
  ) : (
    <p className={cn('text-sm text-muted-foreground', room)}>{t('apps.noState')}</p>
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
      {page ? (
        <AppPage app={app} floorId={floorId} place={place} />
      ) : (
        <AppStateText app={app} floorId={floorId} />
      )}
      {app.commands.length > 0 && <AppCommands app={app} floorId={floorId} />}
      {app.lead && app.grants.lead && <AskLead app={app} floorId={floorId} onStarted={onStarted} />}
    </>
  );
}
