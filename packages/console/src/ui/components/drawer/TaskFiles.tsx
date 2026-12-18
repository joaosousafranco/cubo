import type { ArtifactChange, TaskArtifactsView } from '@cubo/contract/contract/Files';
import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { File, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileKinds } from '../../../domain/models/FileKinds';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { FileViewer } from '../files/FileViewer';
import { useFileViewer } from '../files/useFileViewer';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';

type Listing =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready'; readonly artifacts: TaskArtifactsView };

const CHANGE_STYLE: Readonly<Record<ArtifactChange, string>> = {
  new: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  changed: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  deleted: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

/**
 * What the task made or changed: on a git floor, everything since its branch left the base; on a plain folder, the files
 * written since it began. Each opens in the viewer. The list is read again whenever the task's status changes, so a turn
 * that ends shows what it wrote.
 */
export function TaskFiles({ task }: { task: TaskView }) {
  const fileKinds = useInjection(FileKinds);
  const { t } = useTranslation();
  const { files } = useInjection(OfficeStore);
  const [listing, setListing] = useState<Listing>({ kind: 'loading' });
  const [version, setVersion] = useState(0);
  const workspaceId = listing.kind === 'ready' ? listing.artifacts.workspaceId : undefined;
  const viewer = useFileViewer(task.floorId, workspaceId ?? '');

  useEffect(() => {
    let current = true;
    void files.taskFiles(task.id).then(([artifacts]) => {
      if (current) setListing(artifacts ? { kind: 'ready', artifacts } : { kind: 'failed' });
    });
    return () => {
      current = false;
    };
  }, [files, task.id, task.status, version]);

  const note = (text: string) => <p className="p-5 text-sm text-muted-foreground">{text}</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={cn(
          'flex flex-col overflow-y-auto',
          viewer.shown ? 'max-h-[40%] border-b' : 'flex-1',
        )}
      >
        <div className="flex items-center gap-2 px-5 pt-3">
          <h4 className="flex-1 text-xs font-medium text-muted-foreground">
            {t('taskFiles.list')}
          </h4>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('files.refresh')}
            title={t('files.refresh')}
            onClick={() => setVersion((now) => now + 1)}
          >
            <RefreshCw />
          </Button>
        </div>
        {listing.kind === 'loading' ? (
          note(t('files.loading'))
        ) : listing.kind === 'failed' ? (
          note(t('taskFiles.failed'))
        ) : listing.artifacts.files.length === 0 ? (
          note(t('taskFiles.none'))
        ) : (
          <>
            {!workspaceId && note(t('taskFiles.gone'))}
            <ul aria-label={t('taskFiles.list')} className="px-3 pb-3">
              {listing.artifacts.files.map((file) => {
                const { name, folder } = fileKinds.splitPath(file.path);
                const chosen = viewer.shown?.path === file.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      disabled={file.change === 'deleted' || !workspaceId}
                      aria-current={chosen ? 'true' : undefined}
                      title={file.path}
                      onClick={() => void viewer.show(file.path)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 disabled:cursor-default disabled:hover:bg-transparent [&_svg]:size-3.5 [&_svg]:shrink-0',
                        chosen && 'bg-accent',
                      )}
                    >
                      <File className="text-muted-foreground" />
                      <span className="truncate">{name}</span>
                      {folder && (
                        <small className="truncate text-xs text-muted-foreground">{folder}</small>
                      )}
                      <span
                        className={cn(
                          'ml-auto shrink-0 rounded px-1.5 text-[10px] font-medium',
                          CHANGE_STYLE[file.change],
                        )}
                      >
                        {t(`taskFiles.change.${file.change}`)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {listing.artifacts.truncated &&
              note(t('taskFiles.truncated', { count: listing.artifacts.files.length }))}
          </>
        )}
      </div>
      {viewer.shown && (
        <section aria-label={t('files.viewer')} className="flex min-h-0 flex-1 flex-col">
          <FileViewer
            shown={viewer.shown}
            onOpen={viewer.open}
            onTab={(page, tab) => void viewer.showTab(page, tab)}
          />
        </section>
      )}
    </div>
  );
}
