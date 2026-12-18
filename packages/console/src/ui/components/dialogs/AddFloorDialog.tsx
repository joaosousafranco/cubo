import type { FolderListing } from '@cubo/contract/contract/Folders';
import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowUp, Folder, FolderPlus, HardDrive, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from '../failures/failureMessage';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { Field, FormDialog } from './FormDialog';

const created = z.object({ id: z.string(), readOnly: z.literal(true).optional() });

/** Picks a project folder on the computer running the office, through the server. */
export function AddFloorDialog() {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const [listing, setListing] = useState<FolderListing | undefined>(undefined);
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  /** The name of the folder being made in the one browsed; undefined while no folder is being made. */
  const [newFolder, setNewFolder] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const creatingNow = useRef(false);

  const show = useCallback(
    ([found, failure]: Awaited<ReturnType<typeof store.folders>>) => {
      if (failure) {
        setError(failureMessage(failure.view, t));
        return false;
      }
      setError(undefined);
      setListing(found);
      setPath(found.path);
      return true;
    },
    [t],
  );

  const browse = useCallback(
    async (target?: string) => void show(await store.folders(target)),
    [store, show],
  );

  const createFolder = async (parent: string, folderName: string) => {
    if (creatingNow.current) return;
    creatingNow.current = true;
    setCreating(true);
    const made = show(await store.createFolder(parent, folderName));
    creatingNow.current = false;
    setCreating(false);
    if (made) setNewFolder(undefined);
  };

  useEffect(() => {
    void browse();
  }, [browse]);

  const open = async () => {
    const [floor, failure] = await run('floors.open', {
      path,
      ...(name.trim() ? { name: name.trim() } : {}),
    });
    if (failure) return false;
    const parsed = created.safeParse(floor);
    if (!parsed.success) return true;
    // The floor opens, but nothing its tasks change can be saved to a folder the account may not write in: the warning
    // stays until the person dismisses it, so it is not missed as the floor opens.
    if (parsed.data.readOnly) {
      toast.warning(t('dialogs.addFloor.readOnly', { path }), {
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      });
    }
    void navigate(`/floors/${parsed.data.id}`);
    return true;
  };

  return (
    <FormDialog
      title={t('dialogs.addFloor.title')}
      description={t('dialogs.addFloor.description')}
      submitLabel={t('dialogs.addFloor.open')}
      canSubmit={path.trim().length > 0}
      onSubmit={open}
      wide
    >
      <Field label={t('dialogs.addFloor.path')} htmlFor="floor-path">
        <div className="flex gap-2">
          <Input
            id="floor-path"
            value={path}
            onChange={(event) => setPath(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void browse(path);
              }
            }}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t('dialogs.addFloor.up')}
            disabled={!listing?.parent}
            onClick={() => void browse(listing?.parent)}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t('dialogs.addFloor.newFolder')}
            title={t('dialogs.addFloor.newFolder')}
            disabled={!listing}
            onClick={() => setNewFolder('')}
          >
            <FolderPlus />
          </Button>
        </div>
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex h-64 flex-col overflow-y-auto rounded-lg border">
        {listing && newFolder !== undefined && (
          <div className="flex items-center gap-2 border-b p-2">
            <FolderPlus className="size-4 shrink-0 text-brand" />
            <Input
              aria-label={t('dialogs.addFloor.newFolderName')}
              value={newFolder}
              autoFocus
              onChange={(event) => setNewFolder(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void createFolder(listing.path, newFolder);
                }
              }}
              className="h-8"
            />
            <Button
              type="button"
              size="sm"
              disabled={creating || newFolder.trim().length === 0}
              onClick={() => void createFolder(listing.path, newFolder)}
            >
              {t('dialogs.addFloor.create')}
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={t('dialogs.addFloor.cancelNewFolder')}
              title={t('dialogs.addFloor.cancelNewFolder')}
              onClick={() => setNewFolder(undefined)}
            >
              <X />
            </Button>
          </div>
        )}
        {listing && listing.roots.length > 1 && (
          <div className="flex gap-1 border-b p-2">
            {listing.roots.map((root) => (
              <Button
                key={root}
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void browse(root)}
              >
                <HardDrive />
                {root}
              </Button>
            ))}
          </div>
        )}
        {listing?.folders.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">{t('dialogs.addFloor.empty')}</p>
        )}
        <ul>
          {listing?.folders.map((folder) => (
            <li key={folder.path}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => void browse(folder.path)}
              >
                <Folder className="size-4 text-brand" />
                {folder.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Field label={t('dialogs.addFloor.name')} htmlFor="floor-name">
        <Input
          id="floor-name"
          value={name}
          placeholder={t('dialogs.addFloor.namePlaceholder')}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
