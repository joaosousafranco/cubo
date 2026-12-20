import type { FileDiffView, TaskArtifactsView } from '@cubo/contract/contract/Files';
import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { MessageSquarePlus, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DiffHunks } from '../../../domain/models/DiffHunks';
import { type LineComment, Review } from '../../../domain/models/Review';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { cn } from '../../components/primitives/utils';

const MARKS = { added: '+', removed: '−', same: ' ' } as const;

type Comments = Readonly<Record<string, LineComment>>;

type CommentsProps = {
  readonly comments: Comments;
  readonly onComment: (comment: LineComment) => void;
  readonly onRemove: (key: string) => void;
};

/** A line's comment being written: saved on Enter or with the button, dropped with Esc or Cancel. */
function CommentDraft({
  onSave,
  onCancel,
  line,
}: {
  onSave: (text: string) => void;
  onCancel: () => void;
  line: number;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const save = () => text.trim() && onSave(text.trim());
  return (
    <div className="flex gap-2 p-2">
      <Input
        autoFocus
        aria-label={t('review.commentOn', { line })}
        value={text}
        maxLength={2000}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
          if (event.key === 'Escape') onCancel();
        }}
        className="h-8 font-sans text-sm"
      />
      <Button size="sm" onClick={save} disabled={!text.trim()}>
        {t('review.addComment')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        {t('dialogs.cancel')}
      </Button>
    </div>
  );
}

/** A file's changes since the work began, with a comment on any line that is there now. */
function FileDiff({
  path,
  diff,
  comments,
  onComment,
  onRemove,
}: CommentsProps & { path: string; diff: FileDiffView }) {
  const diffHunks = useInjection(DiffHunks);
  const reviews = useInjection(Review);
  const { t } = useTranslation();
  const [writing, setWriting] = useState<number | undefined>(undefined);
  if (diff.kind !== 'text')
    return <p className="p-3 text-sm text-muted-foreground">{t(`review.diff.${diff.kind}`)}</p>;
  const hunks = diffHunks.diffHunks(diff.before, diff.after);
  if (!hunks)
    return <p className="p-3 text-sm text-muted-foreground">{t('review.diff.tooLarge')}</p>;
  return (
    <table
      aria-label={t('review.changesOf', { path })}
      className="w-full border-collapse font-mono text-xs leading-5"
    >
      {hunks.map((hunk) => (
        <tbody key={`${hunk.beforeStart}:${hunk.afterStart}`} className="border-b">
          {hunk.lines.map((line, index) => {
            const at = line.after;
            const comment = at === undefined ? undefined : comments[reviews.commentKey(path, at)];
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a hunk's lines never move
              <Fragment key={index}>
                <tr
                  data-kind={line.kind}
                  className={cn(
                    'group',
                    line.kind === 'added' && 'bg-emerald-500/15',
                    line.kind === 'removed' && 'bg-rose-500/15',
                  )}
                >
                  <td className="w-8 text-center align-top">
                    {at !== undefined && (
                      <IconButton
                        label={t('review.commentOn', { line: at })}
                        onClick={() => setWriting(at)}
                        className="size-5 opacity-40 group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <MessageSquarePlus aria-hidden />
                      </IconButton>
                    )}
                  </td>
                  <td
                    aria-hidden="true"
                    className="w-10 pr-2 text-right align-top text-muted-foreground select-none"
                  >
                    {at ?? ''}
                  </td>
                  <td aria-hidden="true" className="w-4 align-top select-none">
                    {MARKS[line.kind]}
                  </td>
                  <td className="whitespace-pre-wrap break-all">{line.text}</td>
                </tr>
                {comment && (
                  <tr>
                    <td colSpan={4} className="border-y bg-primary/5 px-3 py-1.5 font-sans">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="flex-1">{comment.text}</span>
                        <IconButton
                          label={t('review.removeComment', { line: comment.line })}
                          onClick={() => onRemove(reviews.commentKey(path, comment.line))}
                        >
                          <Trash2 aria-hidden />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                )}
                {writing !== undefined && writing === at && (
                  <tr>
                    <td colSpan={4} className="border-y bg-muted/40">
                      <CommentDraft
                        line={at}
                        onCancel={() => setWriting(undefined)}
                        onSave={(text) => {
                          onComment({ path, line: at, text });
                          setWriting(undefined);
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

type Listing =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready'; readonly artifacts: TaskArtifactsView };

/**
 * What the work changed, file by file; a file opens to its changes since the work began, where lines take comments.
 * `onListed` hears how many files changed once the list is in (nothing when it could not be read).
 */
export function PacketChanges({
  task,
  onListed,
  ...props
}: CommentsProps & { task: TaskView; onListed?: (changed: number) => void }) {
  const { t } = useTranslation();
  const { files } = useInjection(OfficeStore);
  const [listing, setListing] = useState<Listing>({ kind: 'loading' });
  const [open, setOpen] = useState<{ path: string; diff?: FileDiffView } | undefined>(undefined);

  useEffect(() => {
    let current = true;
    void files.taskFiles(task.id).then(([artifacts]) => {
      if (!current) return;
      setListing(artifacts ? { kind: 'ready', artifacts } : { kind: 'failed' });
      if (artifacts) onListed?.(artifacts.files.length);
    });
    return () => {
      current = false;
    };
  }, [files, task.id, onListed]);

  const show = async (path: string) => {
    setOpen({ path });
    const [diff] = await files.taskDiff(task.id, path);
    setOpen({ path, diff: diff ?? { kind: 'none' } });
  };

  if (listing.kind === 'loading')
    return <p className="text-sm text-muted-foreground">{t('files.loading')}</p>;
  if (listing.kind === 'failed')
    return <p className="text-sm text-muted-foreground">{t('review.noChanges')}</p>;
  const changed = listing.artifacts.files;
  if (changed.length === 0)
    return <p className="text-sm text-muted-foreground">{t('review.noChanges')}</p>;
  const count = (path: string) =>
    Object.values(props.comments).filter((comment) => comment.path === path).length;
  return (
    <ul aria-label={t('review.changes')} className="divide-y rounded-lg border">
      {changed.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            aria-expanded={open?.path === file.path}
            onClick={() => (open?.path === file.path ? setOpen(undefined) : void show(file.path))}
            className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
          >
            <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground">
              {t(`taskFiles.change.${file.change}`)}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.path}</span>
            {count(file.path) > 0 && (
              <span className="text-xs text-brand">
                {t('review.commentCount', { count: count(file.path) })}
              </span>
            )}
          </button>
          {open?.path === file.path &&
            (open.diff ? (
              <div className="max-h-[32rem] overflow-auto border-t">
                <FileDiff path={file.path} diff={open.diff} {...props} />
              </div>
            ) : (
              <p className="border-t p-3 text-sm text-muted-foreground">{t('files.loading')}</p>
            ))}
        </li>
      ))}
    </ul>
  );
}
