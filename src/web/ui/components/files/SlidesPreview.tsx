import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { type Box, type Deck, type Item, type Paragraph, readDeck, type Slide } from '../../../domain/files/Pptx';
import { cn } from '../primitives/utils';

type Loaded =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready'; readonly deck: Deck };

const PX_PER_PT = 96 / 72;
const MIN_WIDTH = 120;
const MAX_WIDTH = 1100;
const ITEM = 'absolute box-border origin-center';

/** The deck at the URL, or null when it cannot be fetched or read. */
async function loadDeck(url: string): Promise<Deck | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const [deck, failure] = await readDeck(await response.arrayBuffer());
    return failure ? null : deck;
  } catch {
    return null;
  }
}

const revoke = (deck: Deck | null) => {
  for (const url of deck?.urls ?? []) URL.revokeObjectURL(url);
};

/** A PowerPoint deck: every slide, one under the other, as a white page as wide as the space it is given. */
export function SlidesPreview({ url }: { url: string }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [width, setWidth] = useState(0);
  const frame = useRef<HTMLElement>(null);

  useEffect(() => {
    let alive = true;
    let shown: Deck | null = null;
    setLoaded({ kind: 'loading' });
    void loadDeck(url).then((deck) => {
      if (!alive) return revoke(deck);
      shown = deck;
      setLoaded(deck ? { kind: 'ready', deck } : { kind: 'failed' });
    });
    return () => {
      alive = false;
      revoke(shown);
    };
  }, [url]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [loaded.kind]);

  if (loaded.kind !== 'ready') {
    return (
      <p className="p-6 text-center text-muted-foreground text-sm">
        {t(loaded.kind === 'loading' ? 'slides.loading' : 'slides.failed')}
      </p>
    );
  }
  const { deck } = loaded;
  const shownWidth = Math.min(Math.max(width, MIN_WIDTH), MAX_WIDTH);
  const scale = shownWidth / deck.width;
  return (
    <section
      ref={frame}
      aria-label={t('slides.label', { count: deck.slides.length })}
      className="flex w-full flex-col items-center gap-6"
    >
      {deck.slides.length === 0 && <p className="p-6 text-muted-foreground text-sm">{t('slides.none')}</p>}
      {deck.slides.map((slide, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a deck is read once and its slides have no identity besides their place
        <figure key={index} className="m-0 flex flex-col items-center gap-2">
          <div
            className="relative overflow-hidden rounded-sm border bg-white shadow-md"
            style={{ width: shownWidth, height: deck.height * scale }}
          >
            <SlideView slide={slide} width={deck.width} height={deck.height} scale={scale} />
          </div>
          <figcaption className="text-muted-foreground text-xs">
            {t('slides.number', { n: index + 1, total: deck.slides.length })}
          </figcaption>
        </figure>
      ))}
    </section>
  );
}

function SlideView({ slide, width, height, scale }: { slide: Slide; width: number; height: number; scale: number }) {
  const style: CSSProperties = {
    width,
    height,
    transform: `scale(${scale})`,
    fontFamily: 'Calibri, Arial, sans-serif',
    background: slide.backgroundImage
      ? `${slide.background} url("${slide.backgroundImage}") center / cover no-repeat`
      : slide.background,
  };
  return (
    <div
      className="absolute top-0 left-0 origin-top-left overflow-hidden text-black"
      style={style}
      role="img"
      aria-label={slideText(slide)}
    >
      {slide.items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a slide is read once and its items have no identity besides their place
        <ItemView key={index} item={item} />
      ))}
    </div>
  );
}

/** A slide's words, for screen readers. */
function slideText(slide: Slide): string {
  const bodies = slide.items.flatMap((item) => {
    if (item.kind === 'shape') return item.text ? [item.text] : [];
    if (item.kind === 'table') return item.rows.flatMap((row) => row.cells.map((cell) => cell.text));
    return [];
  });
  return bodies
    .flatMap((body) => body.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join('')))
    .filter((words) => words.trim())
    .join(' · ');
}

const flip = (box: Box) => `scale(${box.flipH ? -1 : 1}, ${box.flipV ? -1 : 1})`;

const place = (box: Box): CSSProperties => ({
  left: box.x,
  top: box.y,
  width: box.w,
  height: box.h,
  transform: box.rotation || box.flipH || box.flipV ? `rotate(${box.rotation}deg) ${flip(box)}` : undefined,
});

const JUSTIFY = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

function ItemView({ item }: { item: Item }) {
  const { t } = useTranslation();
  switch (item.kind) {
    case 'image':
      return <img className={ITEM} style={place(item.box)} src={item.src} alt="" />;
    case 'line': {
      const { w, h, flipH, flipV } = item.box;
      return (
        <svg
          className={cn(ITEM, 'overflow-visible')}
          style={place({ ...item.box, flipH: false, flipV: false })}
          aria-hidden="true"
        >
          <line
            x1={flipH ? w : 0}
            y1={flipV ? h : 0}
            x2={flipH ? 0 : w}
            y2={flipV ? 0 : h}
            stroke={item.line.color}
            strokeWidth={item.line.width}
          />
        </svg>
      );
    }
    case 'other':
      return (
        <div
          className={cn(
            ITEM,
            'grid place-items-center rounded-md border-2 border-[#c3cad4] border-dashed bg-white/60 text-[#68707a] text-[20px]',
          )}
          style={place(item.box)}
        >
          {t(`slides.${item.label}`)}
        </div>
      );
    case 'table': {
      return (
        <table className={cn(ITEM, 'table-fixed border-collapse')} style={place(item.box)}>
          <colgroup>
            {item.columns.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns have no identity besides their place
              <col key={index} style={{ width: column }} />
            ))}
          </colgroup>
          <tbody>
            {item.rows.map((row, r) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity besides their place
              <tr key={r} style={{ height: row.height }}>
                {row.cells.map((cell, c) => (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity besides their place
                    key={c}
                    colSpan={cell.span}
                    className="overflow-hidden border border-[#c8ccd2] align-top"
                    style={{
                      background: cell.fill ?? undefined,
                      padding: cell.text.inset.map((n) => `${n}px`).join(' '),
                    }}
                  >
                    <Paragraphs paragraphs={cell.text.paragraphs} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case 'shape': {
      const { box, text } = item;
      const style: CSSProperties = {
        ...place(box),
        background: item.image ? `url("${item.image}") center / cover no-repeat` : (item.fill ?? undefined),
        border: item.line ? `${item.line.width}px solid ${item.line.color}` : undefined,
        borderRadius:
          item.geometry === 'ellipse'
            ? '50%'
            : item.geometry === 'roundRect'
              ? Math.min(box.w, box.h) * 0.1667
              : undefined,
      };
      return (
        <div className={ITEM} style={style}>
          {text && (
            <div
              className="absolute inset-0 flex flex-col break-words"
              style={{
                padding: text.inset.map((n) => `${n}px`).join(' '),
                justifyContent: JUSTIFY[text.anchor],
                // Text keeps reading the right way round when the shape is flipped.
                transform: box.flipH || box.flipV ? flip(box) : undefined,
              }}
            >
              <Paragraphs paragraphs={text.paragraphs} />
            </div>
          )}
        </div>
      );
    }
  }
}

function Paragraphs({ paragraphs }: { paragraphs: readonly Paragraph[] }) {
  return paragraphs.map((paragraph, index) => {
    const size = Math.max(...paragraph.runs.map((run) => run.size), paragraph.size) * PX_PER_PT;
    const hanging = paragraph.indent < 0;
    return (
      <p
        // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no identity besides their place
        key={index}
        className="m-0 whitespace-pre-wrap"
        style={{
          textAlign: paragraph.align,
          lineHeight: paragraph.lineHeight,
          fontSize: size,
          minHeight: size * paragraph.lineHeight,
          marginTop: paragraph.spaceBefore,
          marginBottom: paragraph.spaceAfter,
          paddingLeft: paragraph.marginLeft,
          textIndent: paragraph.indent || undefined,
        }}
      >
        {paragraph.bullet && (
          <span
            className="inline-block indent-0"
            style={{ width: hanging ? -paragraph.indent : undefined, marginRight: hanging ? undefined : '0.4em' }}
          >
            {paragraph.bullet}
          </span>
        )}
        {paragraph.runs.map((run, r) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: runs have no identity besides their place
            key={r}
            style={{
              fontSize: run.size * PX_PER_PT,
              fontWeight: run.bold ? 700 : 400,
              fontStyle: run.italic ? 'italic' : undefined,
              textDecoration: run.underline ? 'underline' : undefined,
              color: run.color,
              fontFamily: run.font ? `"${run.font}", Calibri, Arial, sans-serif` : undefined,
            }}
          >
            {run.text}
          </span>
        ))}
      </p>
    );
  });
}
