import type { ConnectorView } from '@cubo/contract/contract/OfficeSnapshot';
import {
  CONNECTOR_KINDS,
  type ConnectorKind,
  type ConnectorSignIn,
  type SignInKind,
  type WritePolicy,
} from '@cubo/contract/kernel/Connectors';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Braces,
  Globe,
  LogOut,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { type FormEvent, lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { NativeSelect } from '../../components/primitives/select';
import { WorkshopsList } from '../../components/workshops/WorkshopsList';

/** Loaded when a connection is first shown: the initial bundle stays within its budget. */
const EventSources = lazy(async () => ({
  default: (await import('./EventSources')).EventSources,
}));

/** What the form holds while the user fills it in. */
export type ConnectionDraft = {
  readonly name: string;
  readonly kind: ConnectorKind;
  readonly address: string;
  readonly signIn: SignInKind;
  /** The header, or the variable, the sign-in goes in. */
  readonly signInName: string;
  readonly secret: string;
  readonly writes: WritePolicy;
  readonly types: readonly string[];
};

const EMPTY: ConnectionDraft = {
  name: '',
  kind: 'mcpHttp',
  address: '',
  signIn: 'none',
  signInName: '',
  secret: '',
  writes: 'off',
  types: [],
};

const KIND_ICONS = { mcpStdio: Terminal, mcpHttp: Plug, openapi: Globe, graphql: Braces } as const;

/** How a connection of each kind may sign in: a server the office starts reads a variable; the others take headers. */
export function signInsFor(kind: ConnectorKind): readonly SignInKind[] {
  return kind === 'mcpStdio' ? ['none', 'env'] : ['none', 'bearer', 'header'];
}

/** The sign-in the draft describes. */
export function signInOf(draft: ConnectionDraft): ConnectorSignIn {
  if (draft.signIn === 'header') return { kind: 'header', header: draft.signInName.trim() };
  if (draft.signIn === 'env') return { kind: 'env', variable: draft.signInName.trim() };
  return { kind: draft.signIn };
}

/** The draft for a connection the user edits; its sign-in itself never comes back. */
export function draftOf(connector: ConnectorView): ConnectionDraft {
  const { signIn } = connector;
  return {
    name: connector.name,
    kind: connector.kind,
    address: connector.address,
    signIn: signIn.kind,
    signInName:
      signIn.kind === 'header' ? signIn.header : signIn.kind === 'env' ? signIn.variable : '',
    secret: '',
    writes: connector.writes,
    types: connector.agentTypeIds ?? [],
  };
}

/** Whether the draft sends the connection somewhere else, so the office forgets its kept sign-in when it is saved. */
export function movesFrom(connector: ConnectorView, draft: ConnectionDraft): boolean {
  const before = draftOf(connector);
  return (
    draft.kind !== before.kind ||
    draft.address.trim() !== before.address ||
    draft.signIn !== before.signIn ||
    draft.signInName.trim() !== before.signInName
  );
}

const isKind = (value: string): value is ConnectorKind =>
  CONNECTOR_KINDS.some((kind) => kind === value);

function ConnectionForm({ editing, onDone }: { editing?: ConnectorView; onDone: () => void }) {
  const selectors = useInjection(OfficeSelectors);
  const floor = useCurrentFloor();
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [draft, setDraft] = useState<ConnectionDraft>(editing ? draftOf(editing) : EMPTY);
  const [saving, setSaving] = useState(false);
  const change = (changes: Partial<ConnectionDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));
  const chooseKind = (kind: ConnectorKind) =>
    change(signInsFor(kind).includes(draft.signIn) ? { kind } : { kind, signIn: 'none' });
  const pickType = (id: string, picked: boolean) =>
    change({ types: picked ? [...draft.types, id] : draft.types.filter((each) => each !== id) });
  const named = draft.signIn === 'header' || draft.signIn === 'env';
  const signsOut = editing?.signedIn === true && movesFrom(editing, draft);
  const keepsSecret = editing?.signedIn === true && !signsOut;
  const label = editing ? t('connections.edit', { name: editing.name }) : t('connections.add');

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const fields = {
      name: draft.name.trim(),
      kind: draft.kind,
      address: draft.address.trim(),
      signIn: signInOf(draft),
      writes: draft.writes,
    };
    const secret = draft.secret.trim();
    const [, failure] = editing
      ? await run('connectors.update', {
          connectorId: editing.id,
          ...fields,
          agentTypeIds: draft.types.length > 0 ? [...draft.types] : null,
        })
      : await run('connectors.add', {
          ...fields,
          ...(draft.types.length > 0 ? { agentTypeIds: [...draft.types] } : {}),
          ...(secret ? { secret } : {}),
        });
    const [, signInFailure] =
      editing && secret && !failure
        ? await run('connectors.signIn', { connectorId: editing.id, secret })
        : [];
    setSaving(false);
    if (!failure && !signInFailure) onDone();
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="connection-name">{t('connections.name')}</Label>
          <Input
            id="connection-name"
            autoComplete="off"
            maxLength={60}
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="connection-kind">{t('connections.kind')}</Label>
          <NativeSelect
            id="connection-kind"
            value={draft.kind}
            onChange={(event) => isKind(event.target.value) && chooseKind(event.target.value)}
          >
            {CONNECTOR_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`connections.kinds.${kind}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="connection-address">
          {t(draft.kind === 'mcpStdio' ? 'connections.command' : 'connections.address')}
        </Label>
        <Input
          id="connection-address"
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          maxLength={2000}
          placeholder={t(`connections.placeholders.${draft.kind}`)}
          value={draft.address}
          onChange={(event) => change({ address: event.target.value })}
        />
        <p className="text-xs text-muted-foreground">{t(`connections.hints.${draft.kind}`)}</p>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">{t('connections.signIn')}</legend>
        <Segmented
          type="single"
          value={draft.signIn}
          onValueChange={(value) => {
            const found = signInsFor(draft.kind).find((kind) => kind === value);
            if (found) change({ signIn: found });
          }}
          aria-label={t('connections.signIn')}
          className="self-start"
        >
          {signInsFor(draft.kind).map((kind) => (
            <SegmentedItem key={kind} value={kind}>
              {t(`connections.signIns.${kind}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        {named && (
          <Input
            aria-label={t(draft.signIn === 'env' ? 'connections.variable' : 'connections.header')}
            placeholder={draft.signIn === 'env' ? 'API_TOKEN' : 'X-Api-Key'}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            maxLength={100}
            value={draft.signInName}
            onChange={(event) => change({ signInName: event.target.value })}
          />
        )}
        {draft.signIn !== 'none' && (
          <>
            <Input
              type="password"
              aria-label={t(keepsSecret ? 'connections.newSecret' : 'connections.secret')}
              placeholder={t(keepsSecret ? 'connections.keepSecret' : 'connections.secret')}
              autoComplete="new-password"
              maxLength={10000}
              value={draft.secret}
              onChange={(event) => change({ secret: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">{t('connections.secretHint')}</p>
          </>
        )}
        {signsOut && <p className="text-xs text-muted-foreground">{t('connections.signsOut')}</p>}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">{t('connections.writes')}</legend>
        <Segmented
          type="single"
          value={draft.writes}
          onValueChange={(value) => {
            if (value === 'off' || value === 'ask') change({ writes: value });
          }}
          aria-label={t('connections.writes')}
          className="self-start"
        >
          <SegmentedItem value="off">{t('connections.writesOff')}</SegmentedItem>
          <SegmentedItem value="ask">{t('connections.writesAsk')}</SegmentedItem>
        </Segmented>
        <p className="text-xs text-muted-foreground">{t('connections.writesHint')}</p>
      </fieldset>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{t('connections.who')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {selectors.listedTypes(snapshot, floor?.id).map((type) => (
            <label key={type.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={draft.types.includes(type.id)}
                onChange={(event) => pickType(type.id, event.target.checked)}
              />
              {type.title}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('connections.whoHint')}</p>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button
          type="submit"
          disabled={
            saving ||
            !draft.name.trim() ||
            !draft.address.trim() ||
            (named && !draft.signInName.trim())
          }
        >
          {editing ? t('dialogs.save') : t('connections.addShort')}
        </Button>
      </div>
    </form>
  );
}

function ConnectionCard({ connector }: { connector: ConnectorView }) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const snapshot = useSnapshot();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const eventSources = snapshot.eventSources.filter(
    (source) => source.connectorId === connector.id,
  ).length;
  const [looking, setLooking] = useState(false);
  if (editing) return <ConnectionForm editing={connector} onDone={() => setEditing(false)} />;
  const Icon = KIND_ICONS[connector.kind];
  const reads = connector.operations.filter((operation) => !operation.write).length;
  const writes = connector.operations.length - reads;
  const types = snapshot.agentTypes
    .filter((type) => connector.agentTypeIds?.includes(type.id))
    .map((type) => type.title);
  const look = async () => {
    setLooking(true);
    await run('connectors.refresh', { connectorId: connector.id });
    setLooking(false);
  };

  return (
    <li aria-label={connector.name} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="font-medium wrap-anywhere">{connector.name}</h2>
        <Badge variant="outline">{t(`connections.kinds.${connector.kind}`)}</Badge>
        {connector.signIn.kind !== 'none' && (
          <Badge variant={connector.signedIn ? 'secondary' : 'outline'}>
            {t(connector.signedIn ? 'connections.signedIn' : 'connections.signedOut')}
          </Badge>
        )}
      </div>
      <p className="font-mono text-xs text-muted-foreground wrap-anywhere" translate="no">
        {connector.address}
      </p>
      {connector.problem && (
        <p role="status" className="text-sm text-destructive">
          {t('connections.problem', { problem: connector.problem })}
        </p>
      )}
      {connector.operations.length > 0 && (
        <details className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
          <summary className="cursor-pointer">
            {t('connections.operations', { reads, writes })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {connector.operations.map((operation) => (
              <li key={operation.name} className="flex flex-col">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs" translate="no">
                    {operation.name}
                  </span>
                  {operation.write && <Badge variant="outline">{t('connections.changes')}</Badge>}
                </span>
                {operation.description && (
                  <span className="text-xs text-muted-foreground">{operation.description}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-muted-foreground">
        {[
          t(connector.writes === 'off' ? 'connections.readOnly' : 'connections.asksToWrite'),
          types.length > 0
            ? t('connections.usedBy', { types: types.join(', ') })
            : t('connections.everyone'),
          connector.lastUsedAt
            ? t('connections.lastUsed', {
                date: new Date(connector.lastUsedAt).toLocaleString(i18n.language, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                }),
              })
            : t('connections.neverUsed'),
        ].join('. ')}
      </p>
      <Suspense>
        <EventSources connectorId={connector.id} name={connector.name} />
      </Suspense>
      {confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">
            {eventSources > 0
              ? t('connections.confirmRemoveEvents', { name: connector.name, count: eventSources })
              : t('connections.confirmRemove', { name: connector.name })}
          </span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('connectors.remove', { connectorId: connector.id })}
          >
            {t('connections.removeShort')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            label={t('workshops.changeWith', { name: connector.name })}
            onClick={() =>
              openDialog({ kind: 'workshop', workshopKind: 'connection', targetId: connector.id })
            }
          >
            <WandSparkles aria-hidden />
          </IconButton>
          <IconButton
            label={t('connections.edit', { name: connector.name })}
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden />
          </IconButton>
          <IconButton
            label={t('connections.refresh', { name: connector.name })}
            disabled={looking}
            onClick={() => void look()}
          >
            <RefreshCw className={looking ? 'animate-spin' : undefined} aria-hidden />
          </IconButton>
          {connector.signedIn && (
            <IconButton
              label={t('connections.signOut', { name: connector.name })}
              onClick={() =>
                void run('connectors.signIn', { connectorId: connector.id, secret: null })
              }
            >
              <LogOut aria-hidden />
            </IconButton>
          )}
          <IconButton
            label={t('connections.remove', { name: connector.name })}
            onClick={() => setConfirming(true)}
          >
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}

/** The connections header: writing one with an agent first and highlighted, adding one by hand after it. */
export function ConnectionsActions({ adding, onAdd }: { adding: boolean; onAdd: () => void }) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  return (
    <>
      <Button onClick={() => openDialog({ kind: 'workshop', workshopKind: 'connection' })}>
        <Sparkles />
        {t('workshops.write')}
      </Button>
      <Button variant="outline" onClick={onAdd} disabled={adding}>
        <Plus />
        {t('connections.add')}
      </Button>
    </>
  );
}

/**
 * The office's connections: MCP servers and APIs its people use through the office, which keeps each sign-in and makes
 * every call itself, so no agent ever holds a token.
 */
export function ConnectionsTab({ adding, onAdded }: { adding: boolean; onAdded: () => void }) {
  const { t } = useTranslation();
  const { connectors } = useSnapshot();
  return (
    <div className="flex flex-col gap-3">
      <div className="empty:hidden">
        <WorkshopsList kind="connection" />
      </div>
      {adding && <ConnectionForm onDone={onAdded} />}
      <ul className="flex flex-col gap-3">
        {connectors.map((connector) => (
          <ConnectionCard key={connector.id} connector={connector} />
        ))}
      </ul>
      {connectors.length === 0 && !adding && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Plug className="size-4" aria-hidden />
          {t('connections.none')}
        </p>
      )}
    </div>
  );
}
