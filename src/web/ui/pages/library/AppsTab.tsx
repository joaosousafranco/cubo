import { AppWindow, Copy, Earth, ExternalLink, FolderOpen, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { AppPreview, AppView } from '#shared/contract/OfficeSnapshot';
import type { AppGrants } from '#shared/kernel/Apps';

import { copyTargets, defaultGrants, readAppPreview } from '../../../domain/models/Apps';
import { floorById } from '../../../domain/models/Selectors';
import { startedTaskId } from '../../../domain/models/Started';
import { useCommand, useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { GrantSwitches } from '../../apps/GrantSwitches';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { NativeSelect } from '../../components/primitives/select';
import { Switch } from '../../components/primitives/switch';
import { Textarea } from '../../components/primitives/textarea';
import { useDialogs } from '../../dialogs/DialogsContext';

/**
 * Makes an app from the user's description: a task on the floor whose person writes it and puts it there. Opens that task
 * once the office shows it, so the user sees it made. Installing from a folder with an APP.md is the other way in.
 */
function CreateForm({ onDone, onFolder }: { onDone: () => void; onFolder: () => void }) {
  const { t } = useTranslation();
  const run = useCommand();
  const navigate = useNavigate();
  const snapshot = useSnapshot();
  const current = useCurrentFloor();
  const [request, setRequest] = useState('');
  const [floorId, setFloorId] = useState(current?.id ?? '');
  const [global, setGlobal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<string>();

  useEffect(() => {
    if (!started || !snapshot.tasks.some((task) => task.id === started)) return;
    void navigate(`/floors/${floorId}/tasks/${started}`);
    onDone();
  }, [started, snapshot.tasks, floorId, navigate, onDone]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const [answer] = await run('apps.create', { floorId, request: request.trim(), ...(global ? { global } : {}) });
    const taskId = startedTaskId(answer);
    if (taskId) setStarted(taskId);
    else setBusy(false);
  };

  return (
    <form onSubmit={create} aria-label={t('apps.add')} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-request">{t('apps.create.request')}</Label>
        <Textarea
          id="app-request"
          value={request}
          maxLength={4000}
          placeholder={t('apps.create.placeholder')}
          onChange={(event) => setRequest(event.target.value)}
          className="min-h-24"
        />
        <p className="text-xs text-muted-foreground">{t('apps.create.hint')}</p>
      </div>
      <GlobalSwitch checked={global} hint={t('apps.create.globalHint')} onChange={setGlobal} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-floor">{t(global ? 'apps.create.floorGlobal' : 'apps.create.floor')}</Label>
        <NativeSelect id="app-floor" value={floorId} onChange={(event) => setFloorId(event.target.value)}>
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="link" size="sm" className="mr-auto px-0" onClick={onFolder}>
          <FolderOpen />
          {t('apps.create.fromFolder')}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !floorId || !request.trim()}>
          <Sparkles />
          {busy ? t('apps.create.creating') : t('apps.create.submit')}
        </Button>
      </div>
    </form>
  );
}

/** Installs an app: its folder and floor first, then everything it may do, each with a switch, before it is installed. */
function InstallForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const run = useCommand();
  const snapshot = useSnapshot();
  const current = useCurrentFloor();
  const [folder, setFolder] = useState('');
  const [floorId, setFloorId] = useState(current?.id ?? '');
  const [global, setGlobal] = useState(false);
  const [preview, setPreview] = useState<AppPreview>();
  const [grants, setGrants] = useState<AppGrants>();
  const [busy, setBusy] = useState(false);

  const inspect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const [answer] = await run('apps.inspect', { folder: folder.trim() });
    setBusy(false);
    const read = readAppPreview(answer);
    if (!read) return;
    setPreview(read);
    setGrants(defaultGrants(read));
  };

  const install = async () => {
    setBusy(true);
    const [, failure] = await run('apps.install', {
      floorId,
      folder: folder.trim(),
      grants: grants!,
      ...(global ? { global } : {}),
    });
    setBusy(false);
    if (!failure) onDone();
  };

  return (
    <form
      onSubmit={inspect}
      aria-label={t('apps.installTitle')}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-folder">{t('apps.folder')}</Label>
        <Input
          id="app-folder"
          value={folder}
          placeholder="/home/me/apps/release-notes"
          onChange={(event) => {
            setFolder(event.target.value);
            setPreview(undefined);
          }}
          className="font-mono text-sm"
        />
        <p className="text-xs text-muted-foreground">{t('apps.folderHint')}</p>
      </div>
      <GlobalSwitch checked={global} hint={t('apps.globalHint')} onChange={setGlobal} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-floor">{t(global ? 'apps.floorGlobal' : 'apps.floor')}</Label>
        <NativeSelect id="app-floor" value={floorId} onChange={(event) => setFloorId(event.target.value)}>
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {preview && grants ? (
        <section aria-labelledby="app-grants" className="flex flex-col gap-3 rounded-md border bg-background p-3">
          <div>
            <h3 id="app-grants" className="text-sm font-semibold">
              {t('apps.grantsTitle', { title: preview.title })}
            </h3>
            <p className="text-sm text-muted-foreground">{preview.description}</p>
            <p className="text-xs text-muted-foreground">{t('apps.grantsHint')}</p>
          </div>
          <GrantSwitches app={preview} grants={grants} onChange={setGrants} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onDone}>
              {t('dialogs.cancel')}
            </Button>
            <Button type="button" disabled={busy || !floorId} onClick={() => void install()}>
              {t('apps.install')}
            </Button>
          </div>
        </section>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            {t('dialogs.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !folder.trim()}>
            {busy ? t('apps.inspecting') : t('apps.inspect')}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Whether the app is global, on every floor, or only on the floor it is made on. */
function GlobalSwitch({
  checked,
  hint,
  disabled,
  onChange,
}: {
  checked: boolean;
  hint: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} className="mt-0.5" />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {t('apps.global')}
        </label>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
    </div>
  );
}

/** Copies the app to another floor, picked from the floors without an app of its name. */
function CopyMenu({ app, disabled, onCopy }: { app: AppView; disabled: boolean; onCopy: (floorId: string) => void }) {
  const { t } = useTranslation();
  const floors = copyTargets(useSnapshot(), app);
  if (floors.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <Copy />
          {t('apps.copy')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {floors.map((floor) => (
          <DropdownMenuItem key={floor.id} onSelect={() => onCopy(floor.id)}>
            {t('apps.copyTo', { floor: floor.name })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * An app: where it is, what it may do (each switch changes at once), and open it, make it global, copy it to another
 * floor, install it again from its folder or delete it.
 */
function AppCard({ app }: { app: AppView }) {
  const { t } = useTranslation();
  const run = useCommand();
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const floor = floorById(snapshot, app.floorId);
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <li aria-label={app.title} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <AppWindow className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="flex-1 font-medium">{app.title}</h2>
        {app.global ? (
          <Badge variant="outline">
            <Earth aria-hidden />
            {t('apps.everyFloor')}
          </Badge>
        ) : (
          floor && <Badge variant="outline">{t('apps.onFloor', { floor: floor.name })}</Badge>
        )}
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">{app.description}</p>
      <p className="-mt-2 font-mono text-xs text-muted-foreground break-all">
        {app.global && floor ? `${t('apps.madeOn', { floor: floor.name })} · ` : ''}
        {app.folder}
      </p>
      <GlobalSwitch
        checked={app.global === true}
        hint={t('apps.globalHint')}
        disabled={busy}
        onChange={(global) => void act(() => run('apps.setGlobal', { appId: app.id, global }))}
      />
      <GrantSwitches
        app={app}
        grants={app.grants}
        disabled={busy}
        onChange={(grants) => void act(() => run('apps.grant', { appId: app.id, grants }))}
      />
      {confirming ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm">
          <span className="flex-1">{t('apps.confirmRemove', { title: app.title })}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => void act(() => run('apps.remove', { appId: app.id }))}
          >
            {t('apps.remove')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => openDialog({ kind: 'app', appId: app.id })}>
            <ExternalLink />
            {t('apps.open')}
          </Button>
          <CopyMenu
            app={app}
            disabled={busy}
            onCopy={(floorId) => void act(() => run('apps.copy', { appId: app.id, floorId }))}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void act(() => run('apps.reinstall', { appId: app.id }))}
          >
            <RefreshCw />
            {t('apps.reinstall')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            <Trash2 />
            {t('apps.remove')}
          </Button>
        </div>
      )}
    </li>
  );
}

/** The Library's apps: create one from a description (or install one from a folder), and each app with what it may do. */
export function AppsTab({ adding, onAdded }: { adding: boolean; onAdded: () => void }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const [fromFolder, setFromFolder] = useState(false);
  const done = () => {
    setFromFolder(false);
    onAdded();
  };
  return (
    <>
      {adding &&
        (fromFolder ? (
          <InstallForm onDone={done} />
        ) : (
          <CreateForm onDone={done} onFolder={() => setFromFolder(true)} />
        ))}
      {snapshot.apps.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <AppWindow className="size-4" />
          {t('apps.none')}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {snapshot.apps.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </ul>
      )}
    </>
  );
}
