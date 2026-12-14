import { useRef, useState } from 'react';

import type { ChangeKind, FileContentView, FileDiffView } from '#shared/contract/Files';

import { type FileKind, kindOf } from '../../../domain/files/FileKinds';
import { useCommand, useOfficeStore } from '../../app/OfficeHooks';

export type PageShown = {
  readonly kind: 'page';
  readonly path: string;
  readonly url: string;
  readonly tab: 'preview' | 'source';
  readonly source?: FileContentView;
};

/** What the viewer shows: a file's text or changes, or a file the browser loads itself (media, a PDF, slides, a page). */
export type Shown =
  | { readonly kind: 'loading'; readonly path: string }
  | { readonly kind: 'failed'; readonly path: string }
  | { readonly kind: 'text'; readonly path: string; readonly content: FileContentView }
  | { readonly kind: 'diff'; readonly path: string; readonly change: ChangeKind; readonly diff: FileDiffView }
  | {
      readonly kind: 'media';
      readonly path: string;
      readonly media: Exclude<FileKind, 'text' | 'html'>;
      readonly url: string;
    }
  | PageShown;

/** Shows the files of one workspace (a floor's folder, or a task's worktree) in the viewer. */
export function useFileViewer(floorId: string, workspaceId: string) {
  const { files } = useOfficeStore();
  const run = useCommand();
  const [shown, setShown] = useState<Shown>();
  // Only the latest file asked for is shown: an older answer that arrives late is dropped.
  const latest = useRef(0);
  const address = (path: string) => ({ floorId, workspaceId, path });

  const start = (path: string): number => {
    latest.current += 1;
    setShown({ kind: 'loading', path });
    return latest.current;
  };
  const settle = (asked: number, next: Shown) => {
    if (asked === latest.current) setShown(next);
  };

  const show = async (path: string) => {
    const asked = start(path);
    const kind = kindOf(path);
    if (kind === 'html') return settle(asked, { kind: 'page', path, url: files.rawUrl(address(path)), tab: 'preview' });
    if (kind !== 'text') return settle(asked, { kind: 'media', path, media: kind, url: files.rawUrl(address(path)) });
    const [content] = await files.readFile(address(path));
    settle(asked, content ? { kind: 'text', path, content } : { kind: 'failed', path });
  };

  /** Shows what changed in a file since the last commit. */
  const showDiff = async (path: string, change: ChangeKind) => {
    const asked = start(path);
    const [diff] = await files.fileDiff(address(path));
    settle(asked, diff ? { kind: 'diff', path, change, diff } : { kind: 'failed', path });
  };

  const showTab = async (page: PageShown, tab: PageShown['tab']) => {
    setShown({ ...page, tab });
    if (tab === 'preview' || page.source) return;
    const [source] = await files.readFile(address(page.path));
    if (source) setShown((now) => (now?.kind === 'page' && now.path === page.path ? { ...now, source } : now));
  };

  return {
    shown,
    show,
    showDiff,
    showTab,
    clear: () => {
      latest.current += 1;
      setShown(undefined);
    },
    open: (path: string) => void run('files.open', address(path)),
  };
}
