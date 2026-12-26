import type { EventSourceView } from '@cubo/contract/kernel/EventSources';
import { useInjection } from '@jsfsi-core/ts-react';
import { Copy, KeyRound, Play, Send, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';

/** What the office answers when it makes a secret: the source and the secret, once. */
const MADE = z.object({ id: z.string(), secret: z.string() });

/** The secret and where it was made, held only while the user reads it. */
type Shown = { readonly name: string; readonly sourceId: string; readonly secret: string };

/** The address a sender posts to: this computer, the port the console is served from. */
const addressOf = (sourceId: string) =>
  `http://127.0.0.1:${window.location.port}/events/${sourceId}`;

/**
 * Examples that read the secret from an environment variable: the secret is never written in them, so a copy of the
 * example is safe to keep in a script or a history.
 */
function Examples({ sourceId }: { sourceId: string }) {
  const url = addressOf(sourceId);
  const body = '{"id":"1","type":"deploy.failed","data":{"service":"api"}}';
  const curl = `curl -X POST ${url} \\\n  -H "Authorization: Bearer $CUBO_EVENT_SECRET" \\\n  -H "Content-Type: application/json" \\\n  -d '${body}'`;
  const powershell = `Invoke-RestMethod -Method Post -Uri ${url} \`\n  -Headers @{ Authorization = "Bearer $env:CUBO_EVENT_SECRET" } \`\n  -ContentType "application/json" -Body '${body}'`;
  return (
    <div className="flex flex-col gap-2">
      {[curl, powershell].map((example) => (
        <pre
          key={example}
          className="overflow-x-auto rounded-md border bg-muted/30 p-2 font-mono text-xs"
          translate="no"
        >
          {example}
        </pre>
      ))}
    </div>
  );
}

/** The secret of a source, shown once with how to use it. */
function SecretPanel({ shown, onDone }: { shown: Shown; onDone: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(shown.secret).then(() => setCopied(true));
  };
  return (
    <section
      aria-label={t('connections.events.secretTitle', { name: shown.name })}
      className="flex flex-col gap-2 rounded-md border border-brand/40 bg-muted/30 p-3 text-sm"
    >
      <h3 className="font-medium">{t('connections.events.secretTitle', { name: shown.name })}</h3>
      <p className="text-xs text-muted-foreground">{t('connections.events.secretOnce')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="font-mono text-xs wrap-anywhere" translate="no">
          {shown.secret}
        </code>
        <Button size="sm" variant="outline" onClick={copy}>
          <Copy aria-hidden />
          {t(copied ? 'connections.events.copied' : 'connections.events.copy')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('connections.events.secretUse')}</p>
      <Examples sourceId={shown.sourceId} />
      <p className="text-xs text-muted-foreground">{t('connections.events.senders')}</p>
      <div className="flex justify-end">
        <Button size="sm" onClick={onDone}>
          {t('connections.events.done')}
        </Button>
      </div>
    </section>
  );
}

type Asking = { readonly kind: 'newSecret' | 'remove'; readonly sourceId: string };

/** One source: when it last heard, and what the user can do with it. */
function SourceRow({
  source,
  onSecret,
}: {
  source: EventSourceView;
  onSecret: (shown: Shown) => void;
}) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [asking, setAsking] = useState<Asking['kind'] | undefined>();
  const [tested, setTested] = useState(false);
  const last = source.lastEventAt
    ? t('connections.events.lastEvent', {
        time: new Date(source.lastEventAt).toLocaleString(i18n.language, {
          dateStyle: 'short',
          timeStyle: 'short',
        }),
      })
    : t('connections.events.noEvent');

  const newSecret = async () => {
    setAsking(undefined);
    const [value, failure] = await run('eventSources.newSecret', { sourceId: source.id });
    const made = MADE.safeParse(value);
    if (!failure && made.success)
      onSecret({ name: source.name, sourceId: source.id, secret: made.data.secret });
  };
  const test = async () => {
    const [, failure] = await run('eventSources.test', { sourceId: source.id });
    setTested(!failure);
  };

  return (
    <li aria-label={source.name} className="flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium wrap-anywhere">{source.name}</span>
        {source.pausedAt && <Badge variant="outline">{t('connections.events.paused')}</Badge>}
        <span className="text-xs text-muted-foreground">{last}</span>
      </div>
      <p className="font-mono text-xs text-muted-foreground wrap-anywhere" translate="no">
        {addressOf(source.id)}
      </p>
      {source.pausedAt && (
        <p className="text-xs text-muted-foreground">{t('connections.events.pausedWhy')}</p>
      )}
      {tested && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('connections.events.tested')}
        </p>
      )}
      {asking ? (
        <fieldset className="flex flex-wrap items-center gap-2">
          <span className="flex-1">
            {t(
              asking === 'remove'
                ? 'connections.events.confirmRemove'
                : 'connections.events.confirmNewSecret',
              { name: source.name },
            )}
          </span>
          <Button size="sm" variant="outline" onClick={() => setAsking(undefined)}>
            {t('connections.events.keep')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              asking === 'remove'
                ? void run('eventSources.remove', { sourceId: source.id })
                : void newSecret()
            }
          >
            {t(
              asking === 'remove' ? 'connections.events.removeShort' : 'connections.events.makeNew',
            )}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {source.pausedAt && (
            <IconButton
              label={t('connections.events.resume', { name: source.name })}
              onClick={() => void run('eventSources.resume', { sourceId: source.id })}
            >
              <Play aria-hidden />
            </IconButton>
          )}
          <IconButton label={t('connections.events.test')} onClick={() => void test()}>
            <Send aria-hidden />
          </IconButton>
          <IconButton
            label={t('connections.events.newSecret', { name: source.name })}
            onClick={() => setAsking('newSecret')}
          >
            <KeyRound aria-hidden />
          </IconButton>
          <IconButton
            label={t('connections.events.remove', { name: source.name })}
            onClick={() => setAsking('remove')}
          >
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}

/** The event sources of one connection: where programs on this computer post events, each with a secret of its own. */
export function EventSources({ connectorId, name }: { connectorId: string; name: string }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const sources = snapshot.eventSources.filter((source) => source.connectorId === connectorId);
  const [adding, setAdding] = useState(false);
  const [sourceName, setSourceName] = useState('');
  const [shown, setShown] = useState<Shown | undefined>();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const [value, failure] = await run('eventSources.create', {
      connectorId,
      name: sourceName.trim(),
    });
    const made = MADE.safeParse(value);
    if (failure || !made.success) return;
    setShown({ name: sourceName.trim(), sourceId: made.data.id, secret: made.data.secret });
    setAdding(false);
    setSourceName('');
  };

  return (
    <section
      aria-label={t('connections.events.list', { name })}
      className="flex flex-col gap-2 rounded-md border bg-muted/20 px-3 py-2"
    >
      <h3 className="text-sm font-medium">{t('connections.events.title')}</h3>
      <p className="text-xs text-muted-foreground">{t('connections.events.hint')}</p>
      {sources.length === 0 && !adding && (
        <p className="text-xs text-muted-foreground">{t('connections.events.none')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {sources.map((source) => (
          <SourceRow key={source.id} source={source} onSecret={setShown} />
        ))}
      </ul>
      {shown && <SecretPanel shown={shown} onDone={() => setShown(undefined)} />}
      {adding ? (
        <form
          onSubmit={create}
          aria-label={t('connections.events.form')}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`event-source-name-${connectorId}`}>
              {t('connections.events.name')}
            </Label>
            <Input
              id={`event-source-name-${connectorId}`}
              value={sourceName}
              maxLength={60}
              onChange={(event) => setSourceName(event.target.value)}
            />
          </div>
          <Button type="button" variant="outline" onClick={() => setAdding(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button type="submit" disabled={sourceName.trim() === ''}>
            {t('connections.events.make')}
          </Button>
        </form>
      ) : (
        <div>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            {t('connections.events.add')}
          </Button>
        </div>
      )}
    </section>
  );
}
