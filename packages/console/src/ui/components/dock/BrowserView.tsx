import type { BrowserTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
  type WheelEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { BrowserFrameView } from '../../../domain/services/office-store/OfficeStore';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState } from '../../app/OfficeHooks';
import { type BrowserInput, buttonOf, keyInput, modifiersOf, pointOn } from './BrowserInputs';

/** The least time between two mouse moves sent to the page. */
const MOVE_INTERVAL_MS = 50;

/**
 * A browser tab, live: pictures of the page sized to the pane, and the reader's mouse, wheel and keys passed on to it.
 * The page is watched only while the pane shows it.
 */
export function BrowserView({ tab }: { tab: BrowserTabView }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const online = useOfficeState().connection === 'online';
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const lastMove = useRef(0);
  const [frame, setFrame] = useState<BrowserFrameView>();
  const tabId = tab.id;

  useEffect(() => {
    const element = box.current;
    if (!element || !online) return;
    const stop = store.subscribeBrowser(tabId, setFrame);
    let size = '';
    const watch = () => {
      const width = Math.max(320, Math.round(element.clientWidth));
      const height = Math.max(240, Math.round(element.clientHeight));
      if (`${width}x${height}` === size) return;
      if (size) void store.command('browser.unwatch', { tabId });
      size = `${width}x${height}`;
      void store.command('browser.watch', { tabId, width, height });
    };
    const observer = new ResizeObserver(watch);
    observer.observe(element);
    watch();
    return () => {
      stop();
      observer.disconnect();
      void store.command('browser.unwatch', { tabId });
    };
  }, [store, tabId, online]);

  const send = (input: BrowserInput) => void store.command('browser.input', { tabId, input });

  const at = (event: { clientX: number; clientY: number }) => {
    const rect = picture.current?.getBoundingClientRect();
    return rect && frame ? pointOn(rect, frame, event.clientX, event.clientY) : undefined;
  };

  const mouse = (event: MouseEvent, type: 'mousePressed' | 'mouseReleased' | 'mouseMoved') => {
    const point = at(event);
    if (!point) return;
    if (type === 'mouseMoved') {
      if (event.timeStamp - lastMove.current < MOVE_INTERVAL_MS) return;
      lastMove.current = event.timeStamp;
    } else box.current?.focus();
    send({
      kind: 'mouse',
      type,
      ...point,
      button: type === 'mouseMoved' && event.buttons === 0 ? 'none' : buttonOf(event.button),
      clickCount: type === 'mouseMoved' ? 0 : Math.max(1, event.detail),
      modifiers: modifiersOf(event),
    });
  };

  const wheel = (event: WheelEvent) => {
    const point = at(event);
    if (point)
      send({
        kind: 'wheel',
        ...point,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        modifiers: modifiersOf(event),
      });
  };

  const key = (event: KeyboardEvent, type: 'keyDown' | 'keyUp') => {
    // The reader's own shortcut for the terminal stays the office's.
    if (event.ctrlKey && event.key === '`') return;
    event.preventDefault();
    send(keyInput(event, type));
  };

  return (
    <div
      ref={box}
      role="application"
      aria-label={t('dock.browser.view', { title: tab.title })}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the page's picture takes the keyboard focus and passes keys on, as the page would
      tabIndex={0}
      onMouseDown={(event) => mouse(event, 'mousePressed')}
      onMouseUp={(event) => mouse(event, 'mouseReleased')}
      onMouseMove={(event) => mouse(event, 'mouseMoved')}
      onContextMenu={(event) => event.preventDefault()}
      onWheel={wheel}
      onKeyDown={(event) => key(event, 'keyDown')}
      onKeyUp={(event) => key(event, 'keyUp')}
      onPaste={(event) => {
        event.preventDefault();
        send({ kind: 'text', text: event.clipboardData.getData('text') });
      }}
      className="relative min-h-0 flex-1 overflow-hidden bg-white outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {frame ? (
        <img
          ref={picture}
          alt=""
          draggable={false}
          src={`data:image/jpeg;base64,${frame.data}`}
          className="size-full select-none object-contain"
        />
      ) : (
        <p className="grid size-full place-items-center text-sm text-muted-foreground">
          {t('dock.browser.loading')}
        </p>
      )}
    </div>
  );
}
