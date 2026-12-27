import { EVENT_OUTCOMES, type EventSourceView } from '@cubo/contract/kernel/EventSources';
import { useInjection } from '@jsfsi-core/ts-react';
import { Copy, History, KeyRound, Play, Send, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';

/** What the office answers when it makes a secret: the source and the secret, once; a signing key too when it signs. */
const MADE = z.object({ id: z.string(), secret: z.string(), signingKey: z.string().optional() });
/** What it answers when signing is switched on: the new signing key, once. */
const SIGNED = z.object({ id: z.string(), signingKey: z.string() });

/** The secret and the signing key, and where they were made, held only while the user reads them. */
type Shown = {
  readonly name: string;
  readonly sourceId: string;
  readonly secret?: string;
  readonly signingKey?: string;
};
/** What the office answers when it is asked for a source's history: metadata only. */
const HISTORY = z.object({
  lines: z.array(
    z.object({
      at: z.string(),
      outcome: z.enum(EVENT_OUTCOMES),
      type: z.string().optional(),
      id: z.string().optional(),
      size: z.number().optional(),
      taskId: z.string().optional(),
      reason: z.string().optional(),
      lost: z.array(z.object({ type: z.string(), id: z.string() })).optional(),
    }),
  ),
});

type HistoryLines = z.infer<typeof HISTORY>['lines'];

/** The reasons the office gives, each with a text of its own; any other is shown as it is. */
const REASON_TEXTS = {
  shape: 'connections.events.reason.shape',
  'too-deep': 'connections.events.reason.too-deep',
  'too-many-keys': 'connections.events.reason.too-many-keys',
  'too-large': 'connections.events.reason.too-large',
  timeout: 'connections.events.reason.timeout',
  flood: 'connections.events.reason.flood',
  'ids-evicted': 'connections.events.reason.ids-evicted',
  'hours-opened': 'connections.events.reason.hours-opened',
  'round-failed': 'connections.events.reason.round-failed',
} as const;

const isKnownReason = (reason: string): reason is keyof typeof REASON_TEXTS =>
  Object.hasOwn(REASON_TEXTS, reason);

/** The address a sender posts to: this computer, the port the console is served from. */
const addressOf = (sourceId: string) =>
  `http://127.0.0.1:${window.location.port}/events/${sourceId}`;

const EXAMPLE_BODY = '{"id":"1","type":"deploy.failed","data":{"service":"api"}}';

function CodeBlocks({ examples }: { examples: readonly string[] }) {
  return (
    <div className="flex flex-col gap-2">
      {examples.map((example) => (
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

/**
 * Examples that read the secret from an environment variable: the secret is never written in them, so a copy of the
 * example is safe to keep in a script or a history.
 */
function Examples({ sourceId }: { sourceId: string }) {
  const url = addressOf(sourceId);
  const curl = `curl -X POST ${url} \\\n  -H "Authorization: Bearer $CUBO_EVENT_SECRET" \\\n  -H "Content-Type: application/json" \\\n  -d '${EXAMPLE_BODY}'`;
  const powershell = `Invoke-RestMethod -Method Post -Uri ${url} \`\n  -Headers @{ Authorization = "Bearer $env:CUBO_EVENT_SECRET" } \`\n  -ContentType "application/json" -Body '${EXAMPLE_BODY}'`;
  return <CodeBlocks examples={[curl, powershell]} />;
}

/**
 * Examples that sign each event: the signature is the HMAC of `timestamp.id.body`. Both the secret and the signing key are
 * read from environment variables and never written in the example. In bash, neither becomes an argument of a program: an
 * argument shows in the list of processes.
 */
function SignedExamples({ sourceId }: { sourceId: string }) {
  const { t } = useTranslation();
  const url = addressOf(sourceId);
  const bash = [
    `# ${t('connections.events.exportFirst')}`,
    'ID=1',
    'TS=$(date +%s)',
    `BODY='${EXAMPLE_BODY}'`,
    // The program reads the key from its environment, and the secret's header comes in on the input (`printf` is the shell's own).
    `SIG=$(printf '%s.%s.%s' "$TS" "$ID" "$BODY" | python3 -c 'import hmac,os,sys; print(hmac.new(os.environ["CUBO_EVENT_SIGNING_KEY"].encode(), sys.stdin.buffer.read(), "sha256").hexdigest())')`,
    `printf 'Authorization: Bearer %s\\n' "$CUBO_EVENT_SECRET" | curl -X POST ${url} \\`,
    '  -H @- \\',
    '  -H "X-Event-Timestamp: $TS" -H "X-Event-Signature: sha256=$SIG" \\',
    '  -d "$BODY"',
  ].join('\n');
  const powershell = [
    '$id = "1"',
    '$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()',
    `$body = '${EXAMPLE_BODY}'`,
    '$hmac = [Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($env:CUBO_EVENT_SIGNING_KEY))',
    '$sig = ($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes("$ts.$id.$body")) | ForEach-Object { $_.ToString("x2") }) -join ""',
    `Invoke-RestMethod -Method Post -Uri ${url} \``,
    '  -Headers @{ Authorization = "Bearer $env:CUBO_EVENT_SECRET"; "X-Event-Timestamp" = "$ts"; "X-Event-Signature" = "sha256=$sig" } `',
    '  -ContentType "application/json" -Body $body',
  ].join('\n');
  return <CodeBlocks examples={[bash, powershell]} />;
}

/** A value shown once, with a button to copy it. */
function Once({ value }: { value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(value).then(() => setCopied(true));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="font-mono text-xs wrap-anywhere" translate="no">
        {value}
      </code>
      <Button size="sm" variant="outline" onClick={copy}>
        <Copy aria-hidden />
        {t(copied ? 'connections.events.copied' : 'connections.events.copy')}
      </Button>
    </div>
  );
}

/** The secret and the signing key of a source, each shown once with how to use it. */
function SecretPanel({ shown, onDone }: { shown: Shown; onDone: () => void }) {
  const { t } = useTranslation();
  const title = t(
    shown.secret ? 'connections.events.secretTitle' : 'connections.events.signingKeyTitle',
    { name: shown.name },
  );
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-md border border-brand/40 bg-muted/30 p-3 text-sm"
    >
      <h3 className="font-medium">{title}</h3>
      <p className="text-xs text-muted-foreground">{t('connections.events.secretOnce')}</p>
      {shown.secret && (
        <>
          <Once value={shown.secret} />
          <p className="text-xs text-muted-foreground">{t('connections.events.secretUse')}</p>
          <Examples sourceId={shown.sourceId} />
        </>
      )}
      {shown.signingKey && (
        <>
          {shown.secret && (
            <h4 className="font-medium">
              {t('connections.events.signingKeyTitle', { name: shown.name })}
            </h4>
          )}
          <Once value={shown.signingKey} />
          <p className="text-xs text-muted-foreground">{t('connections.events.signingUse')}</p>
          <SignedExamples sourceId={shown.sourceId} />
        </>
      )}
      <p className="text-xs text-muted-foreground">{t('connections.events.senders')}</p>
      <div className="flex justify-end">
        <Button size="sm" onClick={onDone}>
          {t('connections.events.done')}
        </Button>
      </div>
    </section>
  );
}

type Asking = 'newSecret' | 'remove' | 'newSigningKey' | 'signingOn' | 'signingOff';

const QUESTIONS = {
  newSecret: { ask: 'connections.events.confirmNewSecret', yes: 'connections.events.makeNew' },
  remove: { ask: 'connections.events.confirmRemove', yes: 'connections.events.removeShort' },
  newSigningKey: {
    ask: 'connections.events.confirmNewSigningKey',
    yes: 'connections.events.makeNewKey',
  },
  signingOn: {
    ask: 'connections.events.confirmSigningOn',
    yes: 'connections.events.signingOnShort',
  },
  signingOff: {
    ask: 'connections.events.confirmSigningOff',
    yes: 'connections.events.signingOffShort',
  },
} as const satisfies Record<Asking, { readonly ask: string; readonly yes: string }>;
/** Each line with a key of its own: the office gives a line no id, and two may be told apart by nothing else. */
function withKeys(lines: HistoryLines) {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = [line.at, line.outcome, line.id, line.taskId, line.reason].join('|');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { key: `${base}|${count}`, line };
  });
}

/** The last 100 events of a source, newest first, as the office noted them: what came, what became of it, and where it went. */
function SourceHistory({ source }: { source: EventSourceView }) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [read, setRead] = useState<{ readonly of: string; readonly lines: HistoryLines }>();
  // What the card says of the source's events changes whenever one is noted: the list is read again then.
  const version = `${source.lastEventAt}|${source.today.accepted}|${source.today.refused}`;

  useEffect(() => {
    // A late answer to an older read must not overwrite a newer one.
    let current = true;
    void run('eventSources.history', { sourceId: source.id }).then(([value, failure]) => {
      if (!current) return;
      const answer = HISTORY.safeParse(value);
      setRead({ of: version, lines: !failure && answer.success ? answer.data.lines : [] });
    });
    return () => {
      current = false;
    };
  }, [run, source.id, version]);

  if (!read) return null;
  const { lines } = read;
  if (lines.length === 0)
    return <p className="text-xs text-muted-foreground">{t('connections.events.historyNone')}</p>;
  return (
    <ol
      aria-label={t('connections.events.historyOf', { name: source.name })}
      className="flex max-h-64 flex-col gap-1 overflow-y-auto text-xs"
    >
      {withKeys(lines).map(({ key, line }) => {
        const automation = snapshot.tasks.find((task) => task.id === line.taskId)?.title;
        const reason =
          line.reason && isKnownReason(line.reason) ? t(REASON_TEXTS[line.reason]) : line.reason;
        return (
          <li key={key} className="flex flex-wrap items-baseline gap-x-2 border-b py-1">
            <time dateTime={line.at} className="text-muted-foreground">
              {new Date(line.at).toLocaleString(i18n.language, {
                dateStyle: 'short',
                timeStyle: 'medium',
              })}
            </time>
            <Badge variant="outline">{t(`connections.events.outcome.${line.outcome}`)}</Badge>
            {line.type && (
              <span className="font-mono wrap-anywhere" translate="no">
                {line.type}
              </span>
            )}
            {line.id && (
              <span className="font-mono text-muted-foreground wrap-anywhere" translate="no">
                {line.id}
              </span>
            )}
            {line.size !== undefined && (
              <span className="text-muted-foreground">
                {t('connections.events.bytes', { count: line.size })}
              </span>
            )}
            {reason && <span className="text-muted-foreground">{reason}</span>}
            {line.taskId && (
              <span>{t('connections.events.wentTo', { title: automation ?? line.taskId })}</span>
            )}
            {line.lost && (
              <span className="text-muted-foreground">
                {t('connections.events.lost', { count: line.lost.length })}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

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
  const [asking, setAsking] = useState<Asking | undefined>();
  const [tested, setTested] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const last = source.lastEventAt
    ? t('connections.events.lastEvent', {
        time: new Date(source.lastEventAt).toLocaleString(i18n.language, {
          dateStyle: 'short',
          timeStyle: 'short',
        }),
      })
    : t('connections.events.noEvent');

  const newSecret = async () => {
    const [value, failure] = await run('eventSources.newSecret', { sourceId: source.id });
    const made = MADE.safeParse(value);
    if (!failure && made.success)
      onSecret({ name: source.name, sourceId: source.id, secret: made.data.secret });
  };
  const signWith = async () => {
    const [value, failure] = await run('eventSources.setSigning', {
      sourceId: source.id,
      signing: true,
    });
    const signed = SIGNED.safeParse(value);
    if (!failure && signed.success)
      onSecret({ name: source.name, sourceId: source.id, signingKey: signed.data.signingKey });
  };
  const confirmed = () => {
    const question = asking;
    setAsking(undefined);
    if (question === 'remove') void run('eventSources.remove', { sourceId: source.id });
    else if (question === 'newSecret') void newSecret();
    else if (question === 'newSigningKey' || question === 'signingOn') void signWith();
    else void run('eventSources.setSigning', { sourceId: source.id, signing: false });
  };
  const test = async () => {
    const [, failure] = await run('eventSources.test', { sourceId: source.id });
    setTested(!failure);
  };

  return (
    <li aria-label={source.name} className="flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium wrap-anywhere">{source.name}</span>
        {source.signing && <Badge variant="outline">{t('connections.events.signed')}</Badge>}
        {source.pausedAt && <Badge variant="outline">{t('connections.events.paused')}</Badge>}
        <span className="text-xs text-muted-foreground">{last}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('connections.events.today', {
          accepted: source.today.accepted,
          refused: source.today.refused,
        })}
      </p>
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
      {showHistory && <SourceHistory source={source} />}
      {asking ? (
        <fieldset className="flex flex-wrap items-center gap-2">
          <span className="flex-1">{t(QUESTIONS[asking].ask, { name: source.name })}</span>
          <Button size="sm" variant="outline" onClick={() => setAsking(undefined)}>
            {t('connections.events.keep')}
          </Button>
          <Button size="sm" variant="destructive" onClick={confirmed}>
            {t(QUESTIONS[asking].yes)}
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
          <IconButton
            label={t(
              showHistory ? 'connections.events.hideHistory' : 'connections.events.history',
              {
                name: source.name,
              },
            )}
            onClick={() => setShowHistory(!showHistory)}
          >
            <History aria-hidden />
          </IconButton>
          <IconButton label={t('connections.events.test')} onClick={() => void test()}>
            <Send aria-hidden />
          </IconButton>
          <IconButton
            label={t('connections.events.newSecret', { name: source.name })}
            onClick={() => setAsking('newSecret')}
          >
            <KeyRound aria-hidden />
          </IconButton>
          {source.signing ? (
            <>
              <IconButton
                label={t('connections.events.newSigningKey', { name: source.name })}
                onClick={() => setAsking('newSigningKey')}
              >
                <ShieldCheck aria-hidden />
              </IconButton>
              <IconButton
                label={t('connections.events.signingOff', { name: source.name })}
                onClick={() => setAsking('signingOff')}
              >
                <ShieldOff aria-hidden />
              </IconButton>
            </>
          ) : (
            <IconButton
              label={t('connections.events.signingOn', { name: source.name })}
              onClick={() => setAsking('signingOn')}
            >
              <ShieldCheck aria-hidden />
            </IconButton>
          )}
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
  const [signing, setSigning] = useState(false);
  const [shown, setShown] = useState<Shown | undefined>();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const [value, failure] = await run('eventSources.create', {
      connectorId,
      name: sourceName.trim(),
      ...(signing ? { signing } : {}),
    });
    const made = MADE.safeParse(value);
    if (failure || !made.success) return;
    setShown({
      name: sourceName.trim(),
      sourceId: made.data.id,
      secret: made.data.secret,
      ...(made.data.signingKey ? { signingKey: made.data.signingKey } : {}),
    });
    setAdding(false);
    setSourceName('');
    setSigning(false);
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
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={signing}
              onChange={(event) => setSigning(event.target.checked)}
            />
            {t('connections.events.sign')}
          </label>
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
