import type { DesignView } from '@cubo/contract/contract/OfficeSnapshot';
import type { MockupLink } from '@cubo/contract/kernel/Designs';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { ChevronLeft, ChevronRight, LayoutTemplate, Maximize, StickyNote } from 'lucide-react';
import { type KeyboardEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type DesignFocus, Designs, SLIDE_SIZE } from '../../../domain/models/Designs';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { DeckExportMenu } from './DeckExportMenu';
import { DesignFeedback } from './DesignFeedback';
import { DesignFrame } from './DesignFrame';
import { DesignHeader } from './DesignHeader';

const BACK = new Set(['ArrowLeft', 'ArrowUp', 'PageUp']);
const ON = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ']);

/**
 * A slide deck: one slide at a time at 16:9, moved through with the buttons, the list or the arrow keys, presented full
 * screen, with its speaker notes. A slide about a mock-up opens it; feedback on a slide goes to whoever drew the deck.
 */
export function DeckView({
  design,
  focus,
  onFocus,
  onOpenMockup,
}: {
  design: DesignView;
  focus: DesignFocus;
  onFocus: (focus: DesignFocus) => void;
  onOpenMockup: (link: MockupLink) => void;
}) {
  const designModel = useInjection(Designs);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const office = useInjection(OfficeStore);
  const { data: pages } = useService(
    {
      service: async () =>
        designModel.readPages((await office.run('designs.pages', { designId: design.id }))[0]),
      staleData: true,
    },
    [office.run, design.id, design.version],
  );
  const stage = useRef<HTMLElement>(null);
  const total = design.slides.length;
  const at = Math.min(Math.max(focus.slide ?? 0, 0), total - 1);
  const slide = design.slides[at]!;
  const go = (to: number) => onFocus({ slide: Math.min(Math.max(to, 0), total - 1) });
  const link = slide.mockup;
  const mockup = link ? designModel.designById(snapshot, link.designId) : undefined;
  const linkedOption = mockup?.options.find((option) => option.id === link?.optionId);
  const keys = (event: KeyboardEvent<HTMLElement>) => {
    if (BACK.has(event.key)) go(at - 1);
    else if (ON.has(event.key)) go(at + 1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DesignHeader design={design} />
      <section
        ref={stage}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the slides move with the arrow keys once the stage has focus
        tabIndex={0}
        aria-label={t('designs.slideOf', { n: at + 1, total, title: slide.title })}
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onKeyDown={keys}
        className="flex min-h-0 flex-1 flex-col bg-muted/40 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring fullscreen:bg-black fullscreen:p-0"
      >
        <DesignFrame
          key={slide.id}
          html={pages?.get(slide.id)}
          title={slide.title}
          width={SLIDE_SIZE.width}
          height={SLIDE_SIZE.height}
        />
      </section>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <Button
          size="icon-sm"
          variant="outline"
          aria-label={t('designs.previous')}
          disabled={at === 0}
          onClick={() => go(at - 1)}
        >
          <ChevronLeft />
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground">
          {t('designs.count', { n: at + 1, total })}
        </span>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label={t('designs.next')}
          disabled={at === total - 1}
          onClick={() => go(at + 1)}
        >
          <ChevronRight />
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{slide.title}</span>
        {link && mockup && (
          <Button size="sm" variant="outline" onClick={() => onOpenMockup(link)}>
            <LayoutTemplate />
            {linkedOption
              ? t('designs.openMockupOption', {
                  title: mockup.title,
                  letter: linkedOption.id.toUpperCase(),
                })
              : t('designs.openMockup', { title: mockup.title })}
          </Button>
        )}
        <DeckExportMenu design={design} />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('designs.present')}
          title={t('designs.present')}
          onClick={() => {
            stage.current?.focus();
            void stage.current?.requestFullscreen?.();
          }}
        >
          <Maximize />
        </Button>
      </div>
      {slide.notes && (
        <details className="border-t px-3 py-2 text-xs">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground">
            <StickyNote className="size-3.5" />
            {t('designs.notes')}
          </summary>
          <p className="mt-1 whitespace-pre-wrap text-pretty">{slide.notes}</p>
        </details>
      )}
      <nav
        aria-label={t('designs.slides')}
        className="flex gap-1 overflow-x-auto border-t px-3 py-2"
      >
        {design.slides.map((each, index) => (
          <button
            key={each.id}
            type="button"
            aria-current={index === at || undefined}
            title={each.title}
            onClick={() => go(index)}
            className={cn(
              'flex max-w-40 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs hover:bg-accent/60',
              index === at && 'border-primary bg-accent font-medium',
            )}
          >
            <span className="tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="truncate">{each.title}</span>
          </button>
        ))}
      </nav>
      <DesignFeedback
        design={design}
        place={{ slideId: slide.id }}
        where={t('designs.slideWhere', { n: at + 1, title: slide.title })}
      />
    </div>
  );
}
