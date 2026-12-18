import type { DesignView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { CircleCheck, Maximize2, Monitor, Smartphone, Tablet } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type DesignFocus,
  Designs,
  VIEWPORT_NAMES,
  VIEWPORTS,
  type Viewport,
} from '../../../domain/models/Designs';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { cn } from '../primitives/utils';
import { DesignFeedback } from './DesignFeedback';
import { DesignFrame } from './DesignFrame';
import { DesignHeader } from './DesignHeader';

type Screen = DesignView['options'][number]['screens'][number];

const VIEWPORT_ICONS = { desktop: Monitor, tablet: Tablet, phone: Smartphone } as const;

/**
 * A mock-up: its options side by side to switch between, each option's screens, shown at a desktop, tablet or phone
 * width. With several options the user picks one, which the agent hears; feedback on what is shown goes to them too.
 */
export function MockupView({
  design,
  focus,
  onFocus,
}: {
  design: DesignView;
  focus: DesignFocus;
  onFocus: (focus: DesignFocus) => void;
}) {
  const designModel = useInjection(Designs);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { data: pages } = useService(
    {
      service: async () =>
        designModel.readPages((await run('designs.pages', { designId: design.id }))[0]),
      staleData: true,
    },
    [run, design.id, design.version],
  );
  const [viewport, setViewport] = useState<Viewport>('desktop');
  const option = designModel.shownOption(design, focus)!;
  const screen = option.screens.find((each) => each.id === focus.screenId) ?? option.screens[0]!;
  const picked = design.vote?.optionId;
  const many = design.options.length > 1;
  const letter = option.id.toUpperCase();
  const where = [
    many ? t('designs.option', { letter, label: option.label }) : undefined,
    screen.title,
  ]
    .filter(Boolean)
    .join(' · ');
  const [full, setFull] = useState(false);
  const pick = (to: Screen) => onFocus({ optionId: option.id, screenId: to.id });
  /** The screen, working: in the pane, and full size to try it. */
  const page = (className: string) => (
    <DesignFrame
      key={`${option.id}/${screen.id}`}
      html={pages?.get(designModel.pageKey(option.id, screen.id))}
      title={t('designs.screenOf', { screen: screen.title, title: design.title })}
      onScreen={(to) => {
        const linked = designModel.linkedScreen(option.screens, to);
        if (linked) pick(linked);
      }}
      width={VIEWPORTS[viewport]}
      className={className}
    />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DesignHeader design={design} />
      <div className="flex flex-col gap-2 border-b px-3 py-2">
        {many && (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              type="single"
              aria-label={t('designs.options')}
              value={option.id}
              onValueChange={(value) => value && onFocus({ optionId: value })}
              className="flex-wrap"
            >
              {design.options.map((each) => (
                <SegmentedItem key={each.id} value={each.id} title={each.summary}>
                  {each.id === picked && (
                    <CircleCheck aria-label={t('designs.picked')} className="text-success" />
                  )}
                  <span className="font-semibold">{each.id.toUpperCase()}</span>
                  <span className="max-w-32 truncate">{each.label}</span>
                </SegmentedItem>
              ))}
            </Segmented>
            {option.id === picked ? (
              <span className="text-xs font-medium text-success">
                {t('designs.youPicked', { letter })}
              </span>
            ) : (
              <Button
                size="sm"
                onClick={() =>
                  void run('designs.vote', { designId: design.id, optionId: option.id })
                }
              >
                <CircleCheck />
                {t('designs.pick', { letter })}
              </Button>
            )}
          </div>
        )}
        {option.summary && (
          <p className="text-xs text-pretty text-muted-foreground">{option.summary}</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ScreenTabs screens={option.screens} current={screen} onPick={pick} />
          <div className="flex items-center gap-1">
            <ViewportSwitch viewport={viewport} onChange={setViewport} />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('designs.tryIt')}
              title={t('designs.tryIt')}
              onClick={() => setFull(true)}
            >
              <Maximize2 />
            </Button>
          </div>
        </div>
      </div>
      {page('bg-muted/40 p-3')}
      <Dialog open={full} onOpenChange={setFull}>
        <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-none flex-col gap-3 p-3 sm:max-w-none sm:p-4">
          <DialogHeader className="pr-8">
            <DialogTitle>{t('designs.tryTitle', { title: design.title, where })}</DialogTitle>
            <DialogDescription>{t('designs.tryHint')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ScreenTabs screens={option.screens} current={screen} onPick={pick} />
            <ViewportSwitch viewport={viewport} onChange={setViewport} />
          </div>
          {page('rounded-lg bg-muted/40 p-2')}
        </DialogContent>
      </Dialog>
      <DesignFeedback
        design={design}
        place={{ optionId: option.id, screenId: screen.id }}
        where={where}
      />
    </div>
  );
}

/** The option's screens to switch between, or the one screen's name. */
function ScreenTabs({
  screens,
  current,
  onPick,
}: {
  screens: readonly Screen[];
  current: Screen;
  onPick: (screen: Screen) => void;
}) {
  const { t } = useTranslation();
  if (screens.length < 2)
    return <span className="text-xs text-muted-foreground">{current.title}</span>;
  return (
    <nav aria-label={t('designs.screens')} className="flex flex-wrap gap-1">
      {screens.map((each) => (
        <button
          key={each.id}
          type="button"
          aria-current={each.id === current.id || undefined}
          onClick={() => onPick(each)}
          className={cn(
            'cursor-pointer rounded-md px-2 py-0.5 text-xs hover:bg-accent/60',
            each.id === current.id && 'bg-accent font-medium',
          )}
        >
          {each.title}
        </button>
      ))}
    </nav>
  );
}

/** The width the screen is laid out at: a desktop's, a tablet's or a phone's. */
function ViewportSwitch({
  viewport,
  onChange,
}: {
  viewport: Viewport;
  onChange: (viewport: Viewport) => void;
}) {
  const designModel = useInjection(Designs);
  const { t } = useTranslation();
  return (
    <Segmented
      type="single"
      aria-label={t('designs.viewport')}
      value={viewport}
      onValueChange={(value) => designModel.isViewport(value) && onChange(value)}
    >
      {VIEWPORT_NAMES.map((each) => {
        const Icon = VIEWPORT_ICONS[each];
        return (
          <SegmentedItem
            key={each}
            value={each}
            aria-label={t(`designs.viewports.${each}`)}
            title={t(`designs.viewports.${each}`)}
          >
            <Icon />
          </SegmentedItem>
        );
      })}
    </Segmented>
  );
}
