import type { ChangeKind, FileContentView, FileDiffView } from '@cubo/contract/contract/Files';
import { useInjection } from '@jsfsi-core/ts-react';
import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DiffHunks } from '../../../domain/models/DiffHunks';
import { type FileKind, FileKinds } from '../../../domain/models/FileKinds';
import { IconButton } from '../IconButton';
import { Button } from '../primitives/button';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';
import { highlight } from './highlight';
import { SlidesPreview } from './SlidesPreview';
import type { PageShown, Shown } from './useFileViewer';

/** The most lines a diff draws: past them, the rest is left to the file's program. */
export const MAX_DIFF_LINES = 4000;

const MODES = ['diff', 'file'] as const;
const TABS = ['preview', 'source'] as const;

const isMode = (value: string): value is (typeof MODES)[number] =>
  MODES.some((mode) => mode === value);
const isTab = (value: string): value is PageShown['tab'] => TABS.some((tab) => tab === value);

/** A note in the viewer's middle: what to do, or why it shows nothing. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="grid flex-1 place-items-center p-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** The text the viewer can edit: a text file's, or a web page's source while it shows. */
function editableText(shown: Shown): string | undefined {
  if (shown.kind === 'text') return shown.content.kind === 'text' ? shown.content.text : undefined;
  if (shown.kind === 'page' && shown.tab === 'source')
    return shown.source?.kind === 'text' ? shown.source.text : undefined;
  return undefined;
}

/**
 * A file as the viewer shows it: its text with line numbers, its changes since the last commit, or the file itself
 * (pictures, video, sound, PDFs, slides, web pages, which run sandboxed).
 */
export function FileViewer({
  shown,
  change,
  onMode,
  onOpen,
  onTab,
  onSave,
  onRemove,
}: {
  shown: Shown | undefined;
  /** How the shown file changed since the last commit, when it did: it can then be seen as its changes. */
  change?: ChangeKind | undefined;
  onMode?: (path: string, mode: 'diff' | 'file') => void;
  onOpen: (path: string) => void;
  onTab: (page: PageShown, tab: PageShown['tab']) => void;
  /** Saves a file's new text; true once it is saved. Without it the viewer only reads. */
  onSave?: (path: string, text: string) => Promise<boolean>;
  /** Asks to delete the shown file. */
  onRemove?: (path: string) => void;
}) {
  const fileKinds = useInjection(FileKinds);
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  if (!shown) return <Note>{t('files.pick')}</Note>;
  if (shown.kind === 'loading') return <Note>{t('files.loading')}</Note>;
  if (shown.kind === 'failed') return <Note>{t('files.failed')}</Note>;
  const deleted = shown.kind === 'diff' && shown.change === 'deleted';
  const canSwitch = onMode && !deleted && (shown.kind === 'diff' || change !== undefined);
  const editable = onSave ? editableText(shown) : undefined;
  const name = shown.path.slice(shown.path.lastIndexOf('/') + 1);
  const save = async (text: string) => {
    setSaving(true);
    const saved = await onSave?.(shown.path, text);
    setSaving(false);
    if (saved) setDraft(undefined);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <span className="min-w-0 flex-1 truncate text-sm">
          <b className="font-medium">{shown.path}</b>
          {shown.kind === 'diff' && (
            <small className="ml-2 text-muted-foreground">
              {t(`files.change.${shown.change}`)}
            </small>
          )}
          {shown.kind === 'text' && (
            <small className="ml-2 text-muted-foreground">
              {fileKinds.formatSize(shown.content.size)}
            </small>
          )}
        </span>
        {draft !== undefined ? (
          <>
            {draft !== editable && (
              <small className="text-xs text-amber-700 dark:text-amber-400">
                {t('files.unsaved')}
              </small>
            )}
            <Button size="sm" variant="outline" onClick={() => setDraft(undefined)}>
              {t('files.cancel')}
            </Button>
            <Button size="sm" disabled={saving} onClick={() => void save(draft)}>
              {t('files.save')}
            </Button>
          </>
        ) : null}
        {draft === undefined && canSwitch && (
          <Segmented
            type="single"
            aria-label={t('files.show')}
            value={shown.kind === 'diff' ? 'diff' : 'file'}
            onValueChange={(mode) => isMode(mode) && onMode(shown.path, mode)}
          >
            {MODES.map((mode) => (
              <SegmentedItem key={mode} value={mode}>
                {t(`files.${mode}`)}
              </SegmentedItem>
            ))}
          </Segmented>
        )}
        {draft === undefined && shown.kind === 'page' && (
          <Segmented
            type="single"
            aria-label={t('files.show')}
            value={shown.tab}
            onValueChange={(tab) => isTab(tab) && onTab(shown, tab)}
          >
            {TABS.map((tab) => (
              <SegmentedItem key={tab} value={tab}>
                {t(`files.${tab}`)}
              </SegmentedItem>
            ))}
          </Segmented>
        )}
        {draft === undefined && editable !== undefined && (
          <IconButton label={t('files.edit', { name })} onClick={() => setDraft(editable)}>
            <Pencil aria-hidden />
          </IconButton>
        )}
        {draft === undefined && !deleted && onRemove && (
          <IconButton label={t('files.remove', { name })} onClick={() => onRemove(shown.path)}>
            <Trash2 aria-hidden />
          </IconButton>
        )}
        {draft === undefined && !deleted && (
          <IconButton label={t('files.openInApp')} onClick={() => onOpen(shown.path)}>
            <ExternalLink aria-hidden />
          </IconButton>
        )}
      </div>
      {draft !== undefined ? (
        <Textarea
          aria-label={t('files.editorOf', { name })}
          value={draft}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          className="min-h-0 flex-1 resize-none rounded-none border-0 p-3 font-mono text-xs leading-5 shadow-none focus-visible:ring-2 focus-visible:ring-inset"
        />
      ) : shown.kind === 'diff' ? (
        <DiffView path={shown.path} diff={shown.diff} />
      ) : shown.kind === 'text' ? (
        <FileText path={shown.path} content={shown.content} />
      ) : shown.kind === 'page' ? (
        <PageView page={shown} />
      ) : (
        <MediaView media={shown.media} url={shown.url} path={shown.path} />
      )}
    </div>
  );
}

function PageView({ page }: { page: PageShown }) {
  const { t } = useTranslation();
  if (page.tab === 'source') {
    return page.source ? (
      <FileText path={page.path} content={page.source} />
    ) : (
      <Note>{t('files.loading')}</Note>
    );
  }
  // Sandboxed twice: here, and by the office's Content-Security-Policy for raw pages. It runs in an origin of its own, so it
  // cannot reach the office.
  return (
    <iframe
      className="min-h-0 w-full flex-1 border-0 bg-white"
      title={page.path}
      src={page.url}
      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
      allow="fullscreen; autoplay; clipboard-write"
      allowFullScreen
    />
  );
}

function MediaView({
  media,
  url,
  path,
}: {
  media: Exclude<FileKind, 'text' | 'html'>;
  url: string;
  path: string;
}) {
  const frame = 'grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/30 p-4';
  switch (media) {
    case 'image':
      return (
        <div className={frame}>
          <img src={url} alt={path} className="max-h-full max-w-full object-contain" />
        </div>
      );
    case 'video':
      return (
        <div className={frame}>
          {/* biome-ignore lint/a11y/useMediaCaption: workspace videos come without captions */}
          <video
            src={url}
            controls
            preload="metadata"
            aria-label={path}
            className="max-h-full max-w-full"
          />
        </div>
      );
    case 'audio':
      return (
        <div className={frame}>
          {/* biome-ignore lint/a11y/useMediaCaption: workspace sounds come without captions */}
          <audio src={url} controls preload="metadata" aria-label={path} />
        </div>
      );
    case 'pdf':
      return <iframe className="min-h-0 w-full flex-1 border-0" title={path} src={url} />;
    case 'slides':
      return (
        <div className="min-h-0 flex-1 overflow-auto">
          <SlidesPreview url={url} />
        </div>
      );
  }
}

/** A file's text with line numbers, highlighted in the language its extension says. */
function FileText({ path, content }: { path: string; content: FileContentView }) {
  const fileKinds = useInjection(FileKinds);
  const { t } = useTranslation();
  if (content.kind === 'binary') return <Note>{t('files.binary')}</Note>;
  if (content.kind === 'tooLarge')
    return <Note>{t('files.tooLarge', { size: fileKinds.formatSize(content.size) })}</Note>;
  const text = content.text.endsWith('\n') ? content.text.slice(0, -1) : content.text;
  const count = text.split('\n').length;
  const html = highlight(text, fileKinds.languageOf(path));
  return (
    <div className="flex min-h-0 flex-1 overflow-auto font-mono text-xs leading-5">
      <pre
        aria-hidden="true"
        className="sticky left-0 shrink-0 bg-muted/40 px-3 py-2 text-right text-muted-foreground select-none"
      >
        {Array.from({ length: count }, (_, i) => i + 1).join('\n')}
      </pre>
      <pre className="min-w-0 flex-1 px-3 py-2">
        {html === undefined ? (
          <code>{text}</code>
        ) : (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js escapes the source before it marks it up
          <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </pre>
    </div>
  );
}

const MARKS = { added: '+', removed: '−', same: ' ' } as const;

/** What changed in a file since the last commit: its hunks, each changed line with the unchanged lines around it. */
function DiffView({ path, diff }: { path: string; diff: FileDiffView }) {
  const diffHunks = useInjection(DiffHunks);
  const { t } = useTranslation();
  if (diff.kind === 'binary') return <Note>{t('files.diffBinary')}</Note>;
  if (diff.kind === 'tooLarge') return <Note>{t('files.diffTooLarge')}</Note>;
  if (diff.kind === 'none') return <Note>{t('files.diffNone')}</Note>;
  const hunks = diffHunks.diffHunks(diff.before, diff.after);
  if (!hunks) return <Note>{t('files.diffTooLarge')}</Note>;
  if (hunks.length === 0) return <Note>{t('files.diffNone')}</Note>;
  let budget = MAX_DIFF_LINES;
  const cut = hunks.reduce((total, hunk) => total + hunk.lines.length, 0) > MAX_DIFF_LINES;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      {cut && (
        <p className="border-b bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground">
          {t('files.diffCut', { count: MAX_DIFF_LINES })}
        </p>
      )}
      <table
        aria-label={t('files.diffOf', { path })}
        className="w-full border-collapse font-mono text-xs leading-5"
      >
        {hunks.map((hunk) => {
          if (budget <= 0) return null;
          const lines = hunk.lines.slice(0, budget);
          budget -= lines.length;
          return (
            <tbody key={`${hunk.beforeStart}:${hunk.afterStart}`} className="border-b">
              <tr className="bg-muted/60 text-muted-foreground">
                <td colSpan={4} className="px-3 py-0.5">
                  @@ -{hunk.beforeStart} +{hunk.afterStart} @@
                </td>
              </tr>
              {lines.map((line, i) => (
                <tr
                  // biome-ignore lint/suspicious/noArrayIndexKey: a hunk's lines never move
                  key={i}
                  data-kind={line.kind}
                  className={cn(
                    line.kind === 'added' && 'bg-emerald-500/15',
                    line.kind === 'removed' && 'bg-rose-500/15',
                  )}
                >
                  <td
                    aria-hidden="true"
                    className="w-10 pr-2 text-right align-top text-muted-foreground select-none"
                  >
                    {line.before ?? ''}
                  </td>
                  <td
                    aria-hidden="true"
                    className="w-10 pr-2 text-right align-top text-muted-foreground select-none"
                  >
                    {line.after ?? ''}
                  </td>
                  <td aria-hidden="true" className="w-4 align-top select-none">
                    {MARKS[line.kind]}
                  </td>
                  <td className="whitespace-pre">{line.text}</td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
