import type { AppPreview, AppView } from '@cubo/contract/contract/OfficeSnapshot';
import type { AppGrants } from '@cubo/contract/kernel/Apps';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  AppWindow,
  Copy,
  Earth,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  Sparkles,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps } from '../../../domain/models/Apps';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { ChangeAppForm } from '../../components/apps/ChangeAppForm';
import { CreateAppForm } from '../../components/apps/CreateAppForm';
import { GlobalSwitch } from '../../components/apps/GlobalSwitch';
import { GrantSwitches } from '../../components/apps/GrantSwitches';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { IconButton } from '../../components/IconButton';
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

/** Installs an app: its folder and floor first, then everything it may do, each with a switch, before it is installed. */
function InstallForm({ onDone }: { onDone: () => void }) {
  const floorApps = useInjection(Apps);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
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
    const read = floorApps.readAppPreview(answer);
    if (!read) return;
    setPreview(read);
    setGrants(floorApps.defaultGrants(read));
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
        <NativeSelect
          id="app-floor"
          value={floorId}
          onChange={(event) => setFloorId(event.target.value)}
        >
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {preview && grants ? (
        <section
          aria-labelledby="app-grants"
          className="flex flex-col gap-3 rounded-md border bg-background p-3"
        >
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

/** Copies the app to another floor, picked from the floors without an app of its name. */
function CopyMenu({
  app,
  disabled,
  onCopy,
}: {
  app: AppView;
  disabled: boolean;
  onCopy: (floorId: string) => void;
}) {
  const floorApps = useInjection(Apps);
  const { t } = useTranslation();
  const floors = floorApps.copyTargets(useSnapshot(), app);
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
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [changing, setChanging] = useState(false);
  const floor = selectors.floorById(snapshot, app.floorId);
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
      {changing && (
        <ChangeAppForm
          app={app}
          floorName={floor?.name ?? app.floorId}
          onDone={() => setChanging(false)}
        />
      )}
      {confirming ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-sm"
        >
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
          <IconButton
            label={t('workshops.changeWith', { name: app.title })}
            aria-expanded={changing}
            onClick={() => setChanging(!changing)}
          >
            <WandSparkles aria-hidden />
          </IconButton>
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

/** How an app is being added: written by an agent from a description, or installed from a folder. */
export type AppAdding = false | 'agent' | 'folder';

/** The apps header: writing one with an agent first and highlighted, installing one from a folder after it. */
export function AppsActions({
  adding,
  onAdd,
}: {
  adding: AppAdding;
  onAdd: (way: 'agent' | 'folder') => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Button onClick={() => onAdd('agent')} disabled={adding === 'agent'}>
        <Sparkles />
        {t('workshops.write')}
      </Button>
      <Button variant="outline" onClick={() => onAdd('folder')} disabled={adding === 'folder'}>
        <FolderOpen />
        {t('apps.fromFolder')}
      </Button>
    </>
  );
}

/** The Library's apps: write one with an agent or install one from a folder, and each app with what it may do. */
export function AppsTab({ adding, onAdded }: { adding: AppAdding; onAdded: () => void }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const current = useCurrentFloor();
  return (
    <>
      {adding === 'folder' && <InstallForm onDone={onAdded} />}
      {adding === 'agent' && <CreateAppForm floorId={current?.id} onDone={onAdded} />}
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
