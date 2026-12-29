import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { PERSON_RUN_MARK } from '@cubo/contract/kernel/Apps';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { CheckCircle2, Play, Send, XCircle } from 'lucide-react';
import { type ReactNode, useState } from 'react';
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
import type { OpenApp } from './useOpenApp';
import { useStillness } from './useStillness';

/** An app's commands on the floor it is used on: run each switched on, and see how its last run went. */
export function AppCommands({ open, floorId }: { open: OpenApp; floorId: string }) {
  const { app } = open;
  const floorApps = useInjection(Apps);
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  // How many clicks were left out since the last one that ran.
  const [leftOut, setLeftOut] = useState(0);
  const clicked = (ran: boolean) => setLeftOut((count) => (ran ? 0 : count + 1));
  const list = (
    <ul aria-label={t('apps.commands')} className="flex flex-col gap-2">
      {app.commands.map((command) => {
        const last = floorApps.lastRun(app, command.name);
        const note = floorApps.noteText(last?.note);
        return (
          <li
            key={command.name}
            aria-label={texts.writtenOut(command.title)}
            className="flex flex-col gap-1 rounded-md border p-2"
          >
            {/* Each part keeps its size whatever a run does, so no run moves a Run button from under a click. */}
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium break-words">
                {texts.writtenOut(command.title)}
              </span>
              <RunButton open={open} command={command.name} floorId={floorId} onClicked={clicked} />
            </div>
            {/* In full: a line cut short would hide what Run starts. */}
            <code className="block text-xs break-all whitespace-pre-wrap text-muted-foreground">
              {texts.writtenOut(command.run)}
            </code>
            <LastRun last={last} />
            {(command.lead || note) && (
              <p
                data-note
                // The box scrolls, so a keyboard has to reach it to read the rest of a long note.
                tabIndex={note ? 0 : undefined}
                className="h-8 overflow-y-auto text-xs break-words text-muted-foreground"
              >
                {note && t(`apps.note.${note.kind}`, note.params)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      {list}
      {/* A new node for each click left out, so the same words are read again. */}
      <p role="status" className="sr-only">
        {leftOut > 0 && <span key={leftOut}>{t('apps.notRun')}</span>}
      </p>
    </>
  );
}

/**
 * Starts a command as the person's own click, so every Run click goes through here. A command turned off, or changed by a
 * new version of the app, takes the button's room all the same, so no row under it moves.
 *
 * A click on a button that only just came to where it is, or was just uncovered, may have been meant for something else,
 * so it is left out until the button has been still a moment, dimmed and dashed meanwhile, and saying so. A click that
 * counts no presses (a key's, say) is not held back; a screen reader's may count one, and is then treated as any other.
 * A held Enter clicks once only.
 */
function RunButton({
  open,
  command,
  floorId,
  onClicked,
}: {
  open: OpenApp;
  command: string;
  floorId: string;
  onClicked(ran: boolean): void;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const changed = open.changed(command);
  const running = open.app.running.includes(command);
  const { ref, still, isStill } = useStillness();
  if (!changed && !open.runnable(command))
    return (
      <span className="flex h-8 w-28 shrink-0 items-center justify-center text-xs text-muted-foreground">
        {t('apps.off')}
      </span>
    );
  return (
    <Button
      ref={ref}
      size="sm"
      variant="outline"
      className="w-28 shrink-0 data-settling:border-dashed data-settling:border-muted-foreground data-settling:opacity-70 disabled:data-settling:opacity-50"
      data-settling={still ? undefined : ''}
      disabled={running || changed}
      onKeyDown={(event) => {
        // Each repeat of a held Enter would click again, or click a button the focus just came back to.
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
      onClick={(event) => {
        const ran = event.detail === 0 || isStill(event.currentTarget);
        onClicked(ran);
        if (!ran) return;
        void run('apps.run', { appId: open.app.id, command, floorId, mark: PERSON_RUN_MARK });
      }}
    >
      <Play />
      {running ? t('apps.running') : t('apps.run')}
    </Button>
  );
}

/**
 * How a command's last run went. A result the person opened stays until they close it, even once newer runs of other
 * commands have pushed it out of what the office keeps.
 */
function LastRun({ last }: { last: AppView['runs'][number] | undefined }) {
  const { t, i18n } = useTranslation();
  const refusalText = useRefusalText();
  const [held, setHeld] = useState<AppView['runs'][number]>();
  if (held && last && last !== held) setHeld(last);
  const run = last ?? held;
  if (!run) return <span className="text-xs text-muted-foreground">{t('apps.never')}</span>;
  return (
    <details
      className="text-xs"
      onToggle={(event) => setHeld(event.currentTarget.open ? run : undefined)}
    >
      <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
        {run.ok ? (
          <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-label={t('apps.ok')} />
        ) : (
          <XCircle className="size-3.5 shrink-0 text-destructive" aria-label={t('apps.failed')} />
        )}
        <span className="truncate">
          {t('apps.ran', {
            when: new Date(run.at).toLocaleString(i18n.language, {
              dateStyle: 'short',
              timeStyle: 'short',
            }),
            by: t(`apps.by.${run.by}`),
          })}
        </span>
      </summary>
      <pre className="mt-1 h-40 overflow-auto rounded bg-muted p-2 font-mono wrap-anywhere whitespace-pre-wrap">
        {run.refused ? refusalText(run.refused) : run.output || t('review.noOutput')}
      </pre>
    </details>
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
        className="min-h-16 shrink-0 wrap-anywhere"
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
        'max-h-64 shrink-0 overflow-auto rounded-md bg-muted p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap',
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
 * An app as it was opened on the floor it is used on: its page with its live state (or the state as text), its commands
 * and its lead. Asking the lead calls onStarted with the task it became.
 *
 * A page's scripts can scroll every box around their frame, `overflow: hidden` ones too, and so slide another Run button
 * under a click. So the frame and the buttons are given separate places: what scrolls here holds the buttons and never the
 * frame, and nothing around both may scroll (`overflow: clip` cannot be scrolled by anything).
 */
export function AppScreen({
  open,
  floorId,
  place,
  onStarted,
  children,
}: {
  open: OpenApp;
  floorId: string;
  place: AppPlace;
  onStarted(taskId: string): void;
  /** What goes after the lead, in the place that scrolls. */
  children?: ReactNode;
}) {
  const { app } = open;
  const page = app.grants.page && app.page !== undefined;
  return (
    <div className="relative -mx-1 flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-clip">
      {page && <AppPage open={open} floorId={floorId} place={place} />}
      <div
        data-app-controls
        className={cn(
          'relative flex min-w-0 flex-col gap-3 overflow-y-auto px-1 pb-1',
          // Its room beside a page does not depend on what it holds, so nothing in it resizes the page over it.
          // A height the person chose for the page leaves about one row (COMMANDS_ROOM_REM).
          page
            ? 'min-h-[min(12rem,30dvh)] flex-[1_1_0] peer-data-[chosen]:min-h-[min(7rem,30dvh)]'
            : 'min-h-0 flex-[0_1_auto]',
        )}
      >
        {!page && <AppStateText app={app} floorId={floorId} />}
        {app.commands.length > 0 && <AppCommands open={open} floorId={floorId} />}
        {app.lead && app.grants.lead && (
          <AskLead app={app} floorId={floorId} onStarted={onStarted} />
        )}
        {children}
      </div>
    </div>
  );
}
