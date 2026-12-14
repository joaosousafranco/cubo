import { ArrowUp, Folder, HardDrive } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { z } from 'zod';

import type { FolderListing } from '#shared/contract/Folders';

import { useCommand, useOfficeStore } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import { Input } from '../components/primitives/input';
import { failureMessage } from '../failures/failureMessage';
import { Field, FormDialog } from './FormDialog';

const created = z.object({ id: z.string() });

/** Picks a project folder on the computer running the office, through the server. */
export function AddFloorDialog() {
  const { t } = useTranslation();
  const store = useOfficeStore();
  const run = useCommand();
  const navigate = useNavigate();
  const [listing, setListing] = useState<FolderListing | undefined>(undefined);
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');

  const browse = useCallback(
    async (target?: string) => {
      const [found, failure] = await store.folders(target);
      if (failure) {
        setError(failureMessage(failure.view, t));
        return;
      }
      setError(undefined);
      setListing(found);
      setPath(found.path);
    },
    [store, t],
  );

  useEffect(() => {
    void browse();
  }, [browse]);

  const open = async () => {
    const [floor, failure] = await run('floors.open', { path, ...(name.trim() ? { name: name.trim() } : {}) });
    if (failure) return false;
    const parsed = created.safeParse(floor);
    if (parsed.success) void navigate(`/floors/${parsed.data.id}`);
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
        </div>
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex h-64 flex-col overflow-y-auto rounded-lg border">
        {listing && listing.roots.length > 1 && (
          <div className="flex gap-1 border-b p-2">
            {listing.roots.map((root) => (
              <Button key={root} type="button" size="sm" variant="ghost" onClick={() => void browse(root)}>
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
