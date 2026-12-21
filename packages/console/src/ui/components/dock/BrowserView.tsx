import type { BrowserTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, type WheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { type BrowserInput, buttonOf, keyInput, modifiersOf, pointOn } from './BrowserInputs';
import { useLiveBrowser } from './useLiveBrowser';

type Wheel = Extract<BrowserInput, { kind: 'wheel' }>;

/** What waits for the next screen refresh: the newest mouse move, and the wheel turns added up. */
type Queued = { move?: BrowserInput; wheel?: Wheel; frame?: number };

/**
 * A browser tab, live: pictures of the page drawn on a canvas as they come, sized to the pane and to the screen's pixel
 * density, and the reader's mouse, wheel and keys passed on to it on the same connection. The page is watched only
 * while the pane shows it. Mouse moves and wheel turns are sent once per screen refresh, so a fast mouse never queues.
 */
export function BrowserView({ tab }: { tab: BrowserTabView }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const queued = useRef<Queued>({});
  const { stream, picture } = useLiveBrowser(tab.id, box, canvas);

  const flush = () => {
    const { move, wheel, frame } = queued.current;
    if (frame !== undefined) cancelAnimationFrame(frame);
    queued.current = {};
    if (move) stream.current?.send(move);
    if (wheel) stream.current?.send(wheel);
  };

  useEffect(
    () => () => {
      const { frame } = queued.current;
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
    [],
  );

  /** Sends at once what is not a move or a turn, after the moves and turns that came before it. */
  const send = (input: BrowserInput) => {
    flush();
    stream.current?.send(input);
  };

  const later = (change: Omit<Queued, 'frame'>) => {
    const next = { ...queued.current, ...change };
    next.frame ??= requestAnimationFrame(flush);
    queued.current = next;
  };

  const at = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.current?.getBoundingClientRect();
    return rect && picture ? pointOn(rect, picture, event.clientX, event.clientY) : undefined;
  };

  const mouse = (event: MouseEvent, type: 'mousePressed' | 'mouseReleased' | 'mouseMoved') => {
    const point = at(event);
    if (!point) return;
    if (type !== 'mouseMoved') box.current?.focus();
    const input: BrowserInput = {
      kind: 'mouse',
      type,
      ...point,
      button: type === 'mouseMoved' && event.buttons === 0 ? 'none' : buttonOf(event.button),
      clickCount: type === 'mouseMoved' ? 0 : Math.max(1, event.detail),
      modifiers: modifiersOf(event),
    };
    if (type === 'mouseMoved') later({ move: input });
    else send(input);
  };

  const wheel = (event: WheelEvent) => {
    const point = at(event);
    if (!point) return;
    const before = queued.current.wheel;
    later({
      wheel: {
        kind: 'wheel',
        ...point,
        deltaX: (before?.deltaX ?? 0) + event.deltaX,
        deltaY: (before?.deltaY ?? 0) + event.deltaY,
        modifiers: modifiersOf(event),
      },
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
      <canvas
        ref={canvas}
        aria-hidden
        className={picture ? 'size-full select-none object-contain' : 'hidden'}
      />
      {picture ? null : (
        <p className="grid size-full place-items-center text-sm text-muted-foreground">
          {t('dock.browser.loading')}
        </p>
      )}
    </div>
  );
}
