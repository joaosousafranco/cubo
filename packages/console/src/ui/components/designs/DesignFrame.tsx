import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { useInjection } from '@jsfsi-core/ts-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Designs } from '../../../domain/models/Designs';
import { cn } from '../primitives/utils';

/**
 * A page an agent drew, in a sandbox: its scripts and forms work, but it has no origin of its own and loads nothing from
 * the network.
 * It is laid out at the size it was drawn for and scaled to the space it is given: a screen fills the height left and
 * never grows past its size; a slide keeps its shape and grows to fill the space, as when presented.
 */
export function DesignFrame({
  html,
  title,
  width,
  height,
  className,
  onScreen,
}: {
  html: string | undefined;
  title: string;
  width: number;
  /** A slide's height: the page keeps its shape. Left out, a screen as tall as the space. */
  height?: number;
  className?: string;
  /** A mock-up's screen: its links to other screens ask for them here. */
  onScreen?: (to: string) => void;
}) {
  const pageDocument = useInjection(PageDocument);
  const designModel = useInjection(Designs);
  const { t } = useTranslation();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const page = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!onScreen) return;
    const heard = (event: MessageEvent) => {
      const to =
        event.source === page.current?.contentWindow
          ? designModel.readScreenRequest(event.data)
          : undefined;
      if (to) onScreen(to);
    };
    window.addEventListener('message', heard);
    return () => window.removeEventListener('message', heard);
  }, [onScreen]);
  /** Measures the box once it is drawn and each time it changes size, until it goes. */
  const box = useCallback((element: HTMLDivElement) => {
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fits = size.width > 0;
  const scale = !fits
    ? 1
    : height
      ? Math.min(
          size.width / width,
          size.height > 0 ? size.height / height : Number.POSITIVE_INFINITY,
        )
      : Math.min(1, size.width / width);
  const pageHeight = height ?? (size.height > 0 ? size.height / scale : 800);
  return (
    <div
      ref={box}
      className={cn('relative grid min-h-0 flex-1 place-items-center overflow-hidden', className)}
    >
      {html === undefined ? (
        <p className="text-sm text-muted-foreground">{t('designs.loading')}</p>
      ) : (
        <div
          className="relative overflow-hidden rounded-sm border bg-white shadow-sm"
          style={{ width: width * scale, height: pageHeight * scale }}
        >
          <iframe
            ref={page}
            title={title}
            sandbox="allow-scripts allow-forms"
            srcDoc={onScreen ? designModel.mockupDocument(html) : pageDocument.of(html)}
            className="absolute top-0 left-0 origin-top-left border-0 bg-white"
            style={{ width, height: pageHeight, transform: `scale(${scale})` }}
          />
        </div>
      )}
    </div>
  );
}
