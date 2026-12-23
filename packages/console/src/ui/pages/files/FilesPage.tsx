import type { FailureView } from '@cubo/contract/contract/Commands';
import {
  type ChangeKind,
  type FileChangeView,
  type FileEntryView,
  FLOOR_WORKSPACE,
  type WorkspaceView,
} from '@cubo/contract/contract/Files';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  File,
  FilePlus,
  Folder,
  FolderPlus,
  RefreshCw,
  TextCursorInput,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router-dom';
import { FileKinds } from '../../../domain/models/FileKinds';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { failureMessage } from '../../components/failures/failureMessage';
import { FileViewer } from '../../components/files/FileViewer';
import { useFileViewer } from '../../components/files/useFileViewer';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/primitives/dialog';
import { Input } from '../../components/primitives/input';
import { NativeSelect } from '../../components/primitives/select';
import { Textarea } from '../../components/primitives/textarea';
import { cn } from '../../components/primitives/utils';
import { PageHeader } from '../PageHeader';

type FolderState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly why: FailureView }
  | {
      readonly kind: 'ready';
      readonly entries: readonly FileEntryView[];
      readonly truncated: boolean;
    };

const INDENT = 14;

type What = 'file' | 'folder';

/** A name being typed in the tree: a new file or folder in a folder, or an entry's new name. */
type Naming =
  | { readonly kind: 'create'; readonly folder: string; readonly what: What }
  | { readonly kind: 'rename'; readonly path: string; readonly name: string };

/** What the tree can do to its entries. */
type TreeActions = {
  readonly naming: Naming | undefined;
  readonly onNew: (folder: string, what: What) => void;
  readonly onRename: (entry: FileEntryView) => void;
  readonly onRemove: (entry: FileEntryView) => void;
  readonly onName: (naming: Naming, name: string) => void;
  readonly onCancel: () => void;
};

/** An entry the user is asked about deleting. */
type Removing = { readonly path: string; readonly name: string; readonly what: What };

const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** A name typed in the tree's place for it: Enter keeps it, Escape or moving elsewhere in the page drops it. */
function NameInput({
  label,
  initial,
  depth,
  onName,
  onCancel,
}: {
  label: string;
  initial: string;
  depth: number;
  onName: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // The name without its extension is what a rename usually changes.
    const dot = initial.lastIndexOf('.');
    field.current?.focus();
    field.current?.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = name.trim();
    if (typed && typed !== initial) onName(typed);
    else onCancel();
  };
  return (
    <form onSubmit={submit} className="py-0.5 pr-2" style={{ paddingLeft: 8 + depth * INDENT }}>
      <Input
        ref={field}
        aria-label={label}
        value={name}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
        }}
        onBlur={() => {
          // Moving to another window keeps the name; moving elsewhere in the page drops it.
          if (document.hasFocus()) onCancel();
        }}
        className="h-7 px-2 text-sm"
      />
    </form>
  );
}

/** An entry's actions, shown while the pointer is on its row or the keyboard is in it. */
function RowActions({ entry, actions }: { entry: FileEntryView; actions: TreeActions }) {
  const { t } = useTranslation();
  return (
    <span className="absolute inset-y-0 right-1 hidden items-center gap-0.5 bg-background/90 group-focus-within:flex group-hover:flex">
      {entry.kind === 'folder' && (
        <>
          <IconButton
            className="size-6"
            label={t('files.newFileIn', { folder: entry.name })}
            onClick={() => actions.onNew(entry.path, 'file')}
          >
            <FilePlus aria-hidden />
          </IconButton>
          <IconButton
            className="size-6"
            label={t('files.newFolderIn', { folder: entry.name })}
            onClick={() => actions.onNew(entry.path, 'folder')}
          >
            <FolderPlus aria-hidden />
          </IconButton>
        </>
      )}
      <IconButton
        className="size-6"
        label={t('files.rename', { name: entry.name })}
        onClick={() => actions.onRename(entry)}
      >
        <TextCursorInput aria-hidden />
      </IconButton>
      <IconButton
        className="size-6"
        label={t('files.remove', { name: entry.name })}
        onClick={() => actions.onRemove(entry)}
      >
        <Trash2 aria-hidden />
      </IconButton>
    </span>
  );
}

/** The letter a source control view marks a changed file with. */
function ChangeBadge({ change }: { change: ChangeKind }) {
  const { t } = useTranslation();
  return (
    <b
      aria-hidden="true"
      className={cn(
        'ml-auto shrink-0 text-[10px] font-semibold',
        change === 'deleted' && 'text-rose-600 dark:text-rose-400',
        (change === 'added' || change === 'untracked') && 'text-emerald-600 dark:text-emerald-400',
        (change === 'modified' || change === 'renamed') && 'text-amber-600 dark:text-amber-400',
      )}
    >
      {t(`files.badge.${change}`)}
    </b>
  );
}

const itemClass = (chosen: boolean) =>
  cn(
    'flex w-full cursor-pointer items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm hover:bg-accent/60 [&_svg]:size-3.5 [&_svg]:shrink-0',
    chosen && 'bg-accent',
  );

function FolderItems({
  path,
  depth,
  folders,
  open,
  chosen,
  changed,
  dirty,
  onToggle,
  onShow,
  actions,
}: {
  path: string;
  depth: number;
  folders: Readonly<Record<string, FolderState>>;
  open: ReadonlySet<string>;
  chosen: string | undefined;
  changed: ReadonlyMap<string, ChangeKind>;
  dirty: ReadonlySet<string>;
  onToggle: (path: string) => void;
  onShow: (path: string) => void;
  actions: TreeActions;
}) {
  const { t } = useTranslation();
  const folder = folders[path];
  const { naming } = actions;
  const note = (text: string) => (
    <p className="py-1 text-xs text-muted-foreground" style={{ paddingLeft: 8 + depth * INDENT }}>
      {text}
    </p>
  );
  if (!folder || folder.kind === 'loading') return note(t('files.loading'));
  if (folder.kind === 'failed') {
    // A folder the account may not list says so, with its path; any other failure is said in general words.
    return note(
      folder.why.name === 'FileNotReadableFailure'
        ? failureMessage(folder.why, t)
        : t('files.failed'),
    );
  }
  const creating = naming?.kind === 'create' && naming.folder === path && (
    <NameInput
      label={t(`files.newName.${naming.what}`)}
      initial=""
      depth={depth}
      onName={(name) => actions.onName(naming, name)}
      onCancel={actions.onCancel}
    />
  );
  if (folder.entries.length === 0) {
    return (
      <>
        {creating}
        {note(t('files.empty'))}
      </>
    );
  }
  return (
    <>
      {creating}
      {folder.entries.map((entry) => {
        const change = changed.get(entry.path);
        const renaming = naming?.kind === 'rename' && naming.path === entry.path && (
          <NameInput
            label={t('files.newNameOf', { name: entry.name })}
            initial={entry.name}
            depth={depth}
            onName={(name) => actions.onName(naming, name)}
            onCancel={actions.onCancel}
          />
        );
        if (entry.kind === 'folder') {
          const expanded = open.has(entry.path);
          return (
            <div key={entry.path}>
              {renaming || (
                <div className="group relative">
                  <button
                    type="button"
                    role="treeitem"
                    aria-expanded={expanded}
                    aria-selected={false}
                    className={itemClass(false)}
                    style={{ paddingLeft: 8 + depth * INDENT }}
                    title={dirty.has(entry.path) ? t('files.holdsChanges') : undefined}
                    onClick={() => onToggle(entry.path)}
                  >
                    {expanded ? <ChevronDown /> : <ChevronRight />}
                    <Folder className="text-muted-foreground" />
                    <span className="truncate">{entry.name}</span>
                    {dirty.has(entry.path) && (
                      <i
                        aria-hidden="true"
                        className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500"
                      />
                    )}
                  </button>
                  <RowActions entry={entry} actions={actions} />
                </div>
              )}
              {expanded && (
                <div>
                  <FolderItems
                    path={entry.path}
                    depth={depth + 1}
                    folders={folders}
                    open={open}
                    chosen={chosen}
                    changed={changed}
                    dirty={dirty}
                    onToggle={onToggle}
                    onShow={onShow}
                    actions={actions}
                  />
                </div>
              )}
            </div>
          );
        }
        if (renaming) return <div key={entry.path}>{renaming}</div>;
        return (
          <div key={entry.path} className="group relative">
            <button
              type="button"
              role="treeitem"
              aria-selected={chosen === entry.path}
              className={itemClass(chosen === entry.path)}
              style={{ paddingLeft: 8 + depth * INDENT + 18 }}
              title={change ? t(`files.change.${change}`) : undefined}
              onClick={() => onShow(entry.path)}
            >
              <File className="text-muted-foreground" />
              <span className="truncate">{entry.name}</span>
              {change && <ChangeBadge change={change} />}
            </button>
            <RowActions entry={entry} actions={actions} />
          </div>
        );
      })}
      {folder.truncated && note(t('files.truncated', { count: folder.entries.length }))}
    </>
  );
}

/** What the changes panel needs to commit the ticked changes; absent where nothing can be committed. */
type Committing = {
  readonly message: string;
  readonly busy: boolean;
  readonly done: string | undefined;
  readonly onMessage: (message: string) => void;
  readonly onCommit: () => void;
};

function CommitBox({ committing, ticked }: { committing: Committing; ticked: number }) {
  const { t } = useTranslation();
  const { message, busy, done, onMessage, onCommit } = committing;
  return (
    <div className="mt-2 flex flex-col gap-1.5 px-1">
      <Textarea
        aria-label={t('files.commit.message')}
        placeholder={t('files.commit.placeholder')}
        value={message}
        disabled={busy}
        onChange={(event) => onMessage(event.target.value)}
        className="min-h-14 text-sm"
      />
      <Button size="sm" disabled={busy || ticked === 0 || message.trim() === ''} onClick={onCommit}>
        {busy ? t('files.commit.committing') : t('files.commit.button', { count: ticked })}
      </Button>
      {done !== undefined && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('files.commit.done', { hash: done })}
        </p>
      )}
    </div>
  );
}

function ChangesList({
  changes,
  chosen,
  selected,
  onShow,
  onToggleSelected,
  onToggleAll,
  committing,
}: {
  changes: readonly FileChangeView[];
  chosen: string | undefined;
  selected: ReadonlySet<string>;
  onShow: (change: FileChangeView) => void;
  onToggleSelected: (path: string) => void;
  onToggleAll: () => void;
  committing: Committing | undefined;
}) {
  const fileKinds = useInjection(FileKinds);
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  return (
    <section aria-label={t('files.changes')} className="border-b px-2 py-2">
      <div className="flex items-center gap-1.5">
        {committing && (
          <input
            type="checkbox"
            aria-label={t('files.commit.selectAll')}
            checked={selected.size === changes.length}
            onChange={onToggleAll}
            className="ml-1 size-3.5 shrink-0 cursor-pointer"
          />
        )}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex w-full cursor-pointer items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground [&_svg]:size-3.5"
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
          {t('files.changes')} · {changes.length}
        </button>
      </div>
      {expanded && (
        <ul className="mt-1">
          {changes.map((change) => {
            const { name, folder } = fileKinds.splitPath(change.path);
            return (
              <li key={change.path} className="flex items-center gap-1">
                {committing && (
                  <input
                    type="checkbox"
                    aria-label={change.path}
                    checked={selected.has(change.path)}
                    onChange={() => onToggleSelected(change.path)}
                    className="ml-1 size-3.5 shrink-0 cursor-pointer"
                  />
                )}
                <button
                  type="button"
                  aria-current={chosen === change.path ? 'true' : undefined}
                  className={cn(itemClass(chosen === change.path), 'min-w-0 flex-1 pl-2')}
                  title={`${change.path} · ${t(`files.change.${change.change}`)}`}
                  onClick={() => onShow(change)}
                >
                  <File className="text-muted-foreground" />
                  <span className="truncate">{name}</span>
                  {folder && (
                    <small className="truncate text-xs text-muted-foreground">{folder}</small>
                  )}
                  <ChangeBadge change={change.change} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {committing && <CommitBox committing={committing} ticked={selected.size} />}
    </section>
  );
}

/**
 * A floor's files: its folder or, on a git floor, an open task's worktree. Folders load when opened; a file opens in the
 * viewer, as its changes since the last commit when it has some, or in the program this computer uses for it.
 */
export function FilesPage() {
  const fileKinds = useInjection(FileKinds);
  const { t } = useTranslation();
  const floor = useCurrentFloor();
  const { files } = useInjection(OfficeStore);
  const [params, setParams] = useSearchParams();
  const workspaceId = params.get('workspace') ?? FLOOR_WORKSPACE;
  const floorId = floor?.id ?? '';
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceView[]>([]);
  const [folders, setFolders] = useState<Readonly<Record<string, FolderState>>>({});
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['']));
  const [changes, setChanges] = useState<readonly FileChangeView[]>([]);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const viewer = useFileViewer(floorId, workspaceId);
  const { run } = useInjection(OfficeStore);
  const [naming, setNaming] = useState<Naming>();
  const [removing, setRemoving] = useState<Removing>();
  const changed = new Map(changes.map((change) => [change.path, change.change] as const));
  const dirty = fileKinds.foldersOf(changes.map((change) => change.path));

  useEffect(() => {
    let current = true;
    void files.workspaces(floorId).then(([found]) => current && setWorkspaces(found ?? []));
    return () => {
      current = false;
    };
  }, [files, floorId, version]);

  useEffect(() => {
    let current = true;
    void files.fileChanges({ floorId, workspaceId }).then(([found]) => {
      if (!current) return;
      setChanges(found ?? []);
      setSelected(new Set((found ?? []).map((change) => change.path)));
    });
    return () => {
      current = false;
    };
  }, [files, floorId, workspaceId, version]);

  const load = useCallback(
    async (path: string) => {
      setFolders((now) => ({ ...now, [path]: { kind: 'loading' } }));
      const [listing, failure] = await files.listFiles({ floorId, workspaceId, path });
      setFolders((now) => ({
        ...now,
        [path]: failure ? { kind: 'failed', why: failure.view } : { kind: 'ready', ...listing },
      }));
    },
    [files, floorId, workspaceId],
  );

  // A new workspace, or a refresh: the open folders load again.
  useEffect(() => {
    setFolders({});
    for (const path of open) void load(path);
  }, [load, version]);

  // A file asked for in the address (from the search, say) opens with the folders above it.
  const asked = params.get('open');
  const reveal = useRef(viewer.show);
  reveal.current = viewer.show;
  useEffect(() => {
    if (!asked) return;
    const above = fileKinds.foldersOf([asked]);
    setOpen((now) => new Set([...now, ...above]));
    for (const folder of above) void load(folder);
    void reveal.current(asked);
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        next.delete('open');
        return next;
      },
      { replace: true },
    );
  }, [asked, load, setParams]);

  if (!floor) return <Navigate to="/" replace />;

  const toggle = (path: string) => {
    const next = new Set(open);
    if (next.has(path)) next.delete(path);
    else {
      next.add(path);
      if (folders[path]?.kind !== 'ready') void load(path);
    }
    setOpen(next);
  };

  /** A changed text file or page opens on its changes; the viewer switches it to the file itself. */
  const diffable = (path: string) =>
    fileKinds.kindOf(path) === 'text' || fileKinds.kindOf(path) === 'html';

  const show = (path: string) => {
    const change = changed.get(path);
    return change && diffable(path) ? viewer.showDiff(path, change) : viewer.show(path);
  };

  const showChange = (change: FileChangeView) =>
    change.change === 'deleted' || diffable(change.path)
      ? viewer.showDiff(change.path, change.change)
      : viewer.show(change.path);

  const address = (path: string) => ({ floorId, workspaceId, path });
  const under = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

  const startNew = (folder: string, what: What) => {
    if (!open.has(folder)) toggle(folder);
    setNaming({ kind: 'create', folder, what });
  };

  const name = async (now: Naming, typed: string) => {
    setNaming(undefined);
    if (now.kind === 'create') {
      const path = joinPath(now.folder, typed);
      const [, failure] = await run('files.create', { ...address(path), kind: now.what });
      if (failure) return;
      setVersion((at) => at + 1);
      if (now.what === 'file') void viewer.show(path);
      return;
    }
    const to = now.path.slice(0, now.path.lastIndexOf('/') + 1) + typed;
    const [, failure] = await run('files.rename', { ...address(now.path), to });
    if (failure) return;
    setOpen(
      (at) =>
        new Set(
          [...at].map((path) => (under(path, now.path) ? to + path.slice(now.path.length) : path)),
        ),
    );
    setVersion((at) => at + 1);
    const shown = viewer.shown?.path;
    if (shown !== undefined && under(shown, now.path))
      void viewer.show(to + shown.slice(now.path.length));
  };

  const remove = async (now: Removing) => {
    setRemoving(undefined);
    const [, failure] = await run('files.remove', address(now.path));
    if (failure) return;
    setOpen((at) => new Set([...at].filter((path) => !under(path, now.path) || path === '')));
    setVersion((at) => at + 1);
    const shown = viewer.shown?.path;
    if (shown !== undefined && under(shown, now.path)) viewer.clear();
  };

  const save = async (path: string, text: string) => {
    const [, failure] = await run('files.write', { ...address(path), text });
    if (failure) return false;
    setVersion((at) => at + 1);
    void viewer.show(path);
    return true;
  };

  const askRemove = (path: string) => {
    const entryName = path.slice(path.lastIndexOf('/') + 1);
    setRemoving({ path, name: entryName, what: 'file' });
  };

  const actions: TreeActions = {
    naming,
    onNew: startNew,
    onRename: (entry) => setNaming({ kind: 'rename', path: entry.path, name: entry.name }),
    onRemove: (entry) =>
      setRemoving({
        path: entry.path,
        name: entry.name,
        what: entry.kind === 'folder' ? 'folder' : 'file',
      }),
    onName: (now, typed) => void name(now, typed),
    onCancel: () => setNaming(undefined),
  };

  const refresh = () => {
    setVersion((now) => now + 1);
    const path = viewer.shown?.path;
    if (path !== undefined) void show(path);
  };

  const chooseWorkspace = (id: string) => {
    setParams((now) => {
      const next = new URLSearchParams(now);
      if (id === FLOOR_WORKSPACE) next.delete('workspace');
      else next.set('workspace', id);
      return next;
    });
    setOpen(new Set(['']));
    viewer.clear();
  };

  const workspace = workspaces.find((candidate) => candidate.id === workspaceId);

  const toggleSelected = (path: string) =>
    setSelected((now) => {
      const next = new Set(now);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const toggleAll = () =>
    setSelected(
      selected.size === changes.length ? new Set() : new Set(changes.map((change) => change.path)),
    );

  const commit = async () => {
    setBusy(true);
    const [hash, failure] = await run('files.commit', {
      floorId,
      workspaceId,
      paths: changes.filter((change) => selected.has(change.path)).map((change) => change.path),
      message,
    });
    setBusy(false);
    if (failure) return;
    setMessage('');
    setDone(String(hash));
    setVersion((at) => at + 1);
  };

  const canCommit =
    workspace?.kind === 'worktree' || (workspaceId === FLOOR_WORKSPACE && floor.git);
  const committing: Committing | undefined = canCommit
    ? { message, busy, done, onMessage: setMessage, onCommit: () => void commit() }
    : undefined;
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('files.title')}
        subtitle={t('files.subtitle', { floor: floor.name })}
        about={t('files.about')}
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {workspaces.length > 1 && (
              <NativeSelect
                aria-label={t('files.workspace')}
                value={workspaceId}
                onChange={(event) => chooseWorkspace(event.target.value)}
                className="min-w-0 flex-1 sm:w-72 sm:flex-none"
              >
                {workspaces.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.kind === 'floor'
                      ? t('files.floorFolder', { name: candidate.name })
                      : candidate.kind === 'copy'
                        ? t('files.copyOf', { title: candidate.name })
                        : t('files.worktreeOf', {
                            title: candidate.name,
                            branch: candidate.branch ?? candidate.path,
                          })}
                  </option>
                ))}
              </NativeSelect>
            )}
            <Button
              variant="outline"
              size="icon"
              aria-label={t('files.refresh')}
              title={t('files.refresh')}
              onClick={refresh}
            >
              <RefreshCw />
            </Button>
          </div>
        }
      />
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={t('files.tree')}
          className={cn(
            'flex w-full flex-col md:w-72 md:shrink-0 md:border-r lg:w-80',
            viewer.shown && 'max-md:hidden',
          )}
        >
          <div className="flex items-center gap-1 border-b py-1 pr-1 pl-3">
            <p
              className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
              title={workspace?.path}
            >
              {workspace?.path ?? floor.path}
            </p>
            <IconButton
              className="size-7"
              label={t('files.newFile')}
              onClick={() => startNew('', 'file')}
            >
              <FilePlus aria-hidden />
            </IconButton>
            <IconButton
              className="size-7"
              label={t('files.newFolder')}
              onClick={() => startNew('', 'folder')}
            >
              <FolderPlus aria-hidden />
            </IconButton>
          </div>
          {changes.length > 0 && (
            <ChangesList
              changes={changes}
              chosen={viewer.shown?.path}
              selected={selected}
              onShow={showChange}
              onToggleSelected={toggleSelected}
              onToggleAll={toggleAll}
              committing={committing}
            />
          )}
          <div
            role="tree"
            aria-label={t('files.tree')}
            className="min-h-0 flex-1 overflow-y-auto p-1"
          >
            <FolderItems
              path=""
              depth={0}
              folders={folders}
              open={open}
              chosen={viewer.shown?.path}
              changed={changed}
              dirty={dirty}
              onToggle={toggle}
              onShow={(path) => void show(path)}
              actions={actions}
            />
          </div>
        </aside>
        <section
          aria-label={t('files.viewer')}
          className={cn('flex min-w-0 flex-1 flex-col', !viewer.shown && 'max-md:hidden')}
        >
          <div className="border-b px-2 py-1 md:hidden">
            <Button variant="ghost" size="sm" onClick={viewer.clear}>
              <ArrowLeft />
              {t('files.backToTree')}
            </Button>
          </div>
          <FileViewer
            key={viewer.shown?.path}
            shown={viewer.shown}
            change={viewer.shown ? changed.get(viewer.shown.path) : undefined}
            onMode={(path, mode) => {
              const change = changed.get(path);
              void (mode === 'diff' && change ? viewer.showDiff(path, change) : viewer.show(path));
            }}
            onOpen={viewer.open}
            onTab={(page, tab) => void viewer.showTab(page, tab)}
            onSave={save}
            onRemove={askRemove}
          />
        </section>
      </div>
      <Dialog
        open={removing !== undefined}
        onOpenChange={(opened) => !opened && setRemoving(undefined)}
      >
        {removing && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('files.removeTitle', { name: removing.name })}</DialogTitle>
              <DialogDescription>
                {t(removing.what === 'folder' ? 'files.removeFolder' : 'files.removeFile')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRemoving(undefined)}>
                {t('files.cancel')}
              </Button>
              <Button variant="destructive" onClick={() => void remove(removing)}>
                {t('files.removeShort')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
