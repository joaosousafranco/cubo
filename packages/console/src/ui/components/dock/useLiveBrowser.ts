import { useInjection } from '@jsfsi-core/ts-react';
import { type RefObject, useEffect, useRef, useState } from 'react';

import type { BrowserStreamHandle } from '../../../domain/ports/BrowserStreams';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState } from '../../app/OfficeHooks';

/** The page's address, and for a task's test browser, whose browser it shows. */
export type LivePage = { readonly url?: string; readonly source?: 'browser' | 'testRun' };

/** The size in CSS pixels of the page in the picture on show. */
export type LivePicture = { readonly width: number; readonly height: number };

/** The least size a pane asks the page to draw at. */
const MIN_WIDTH = 320;
const MIN_HEIGHT = 240;
/** Pictures are drawn at the screen's pixel density, up to twice the page's size. */
const MAX_SCALE = 2;

/**
 * A browser tab's live view in a pane: opens its own connection while the pane shows the tab and the office is
 * online, tells it the pane's size (and again when it changes), draws each picture on the canvas, and says when it has.
 * React state changes only when the page's size, address or ending does, never per picture.
 */
export function useLiveBrowser(
  tabId: string,
  box: RefObject<HTMLElement | null>,
  canvas: RefObject<HTMLCanvasElement | null>,
) {
  const store = useInjection(OfficeStore);
  const online = useOfficeState().connection === 'online';
  const stream = useRef<BrowserStreamHandle>(undefined);
  const [picture, setPicture] = useState<LivePicture>();
  const [page, setPage] = useState<LivePage>();
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    const element = box.current;
    const surface = canvas.current;
    if (!element || !surface || !online) return;
    setEnded(false);
    const handle = store.openBrowser(tabId, {
      onFrame: (bytes, width, height) => {
        setPicture((shown) =>
          shown?.width === width && shown.height === height ? shown : { width, height },
        );
        void store.paintBrowser(surface, bytes).then(() => handle.shown());
      },
      onPage: (next) =>
        setPage((shown) =>
          shown?.url === next.url && shown?.source === next.source ? shown : next,
        ),
      onEnded: () => setEnded(true),
    });
    stream.current = handle;
    let size = '';
    const resize = () => {
      const width = Math.max(MIN_WIDTH, Math.round(element.clientWidth));
      const height = Math.max(MIN_HEIGHT, Math.round(element.clientHeight));
      const scale = Math.min(MAX_SCALE, Math.max(1, window.devicePixelRatio));
      if (`${width}x${height}@${scale}` === size) return;
      size = `${width}x${height}@${scale}`;
      handle.size(width, height, scale);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => {
      observer.disconnect();
      stream.current = undefined;
      handle.close();
    };
  }, [store, tabId, online, box, canvas]);

  return { stream, picture, page, ended };
}
