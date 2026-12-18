import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../primitives/utils';
import { DOCK_ICONS } from './DockIcons';
import { DOCK_PANES, type DockPane, namesFit } from './DockState';
import { SUGGESTED } from './SuggestedStyle';

const TAB = 'shrink-0 rounded-md text-xs font-medium whitespace-nowrap [&_svg]:size-3.5';
const NAMED_TAB = 'flex items-center gap-1.5 px-2 py-1';
const BADGE =
  'grid min-w-4 place-items-center rounded-full px-1 text-[0.625rem] leading-4 font-semibold tabular-nums';

type Props = {
  readonly pane: DockPane;
  readonly counts: Readonly<Record<DockPane, number>>;
  readonly onShow: (pane: DockPane) => void;
  /** The office suggests the Chat section: it glows while another section shows. */
  readonly chatSuggested?: boolean;
};

/**
 * The side pane's sections, as tabs. They are named when the named sections, with their badges, fit in the width the
 * row has; otherwise each shows only its icon and badge. The named sections are measured on an invisible copy that is
 * always named, so the choice never changes what it measures and cannot flip back and forth. The section shown is
 * always scrolled into view.
 */
export function DockSections({ pane: shown, counts, onShow, chatSuggested = false }: Props) {
  const { t, i18n } = useTranslation();
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [names, setNames] = useState<HTMLDivElement | null>(null);
  const [named, setNamed] = useState(false);
  const selectedTab = useRef<HTMLButtonElement>(null);
  const badges = DOCK_PANES.map((pane) => counts[pane]).join(' ');

  // A badge, the language or the room the row has changes whether the names fit.
  useLayoutEffect(() => {
    if (!row || !names) return;
    const measure = () => setNamed(namesFit(row.clientWidth, names.scrollWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(names);
    return () => observer.disconnect();
  }, [row, names, i18n.language, badges]);

  // The section shown moves whenever the pane opens, shows another section or changes how it shows them.
  useEffect(() => {
    selectedTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [shown, named]);

  return (
    <div className="relative min-w-0 flex-1 overflow-hidden">
      <div
        ref={setRow}
        role="tablist"
        aria-label={t('dock.title')}
        className={cn('flex w-full overflow-x-auto', named ? 'gap-1' : 'gap-0.5')}
      >
        {DOCK_PANES.map((pane) => {
          const Icon = DOCK_ICONS[pane];
          const count = counts[pane];
          const selected = shown === pane;
          const name = t(`dock.${pane}.title`);
          const label = count > 0 ? `${name}, ${t('dock.openTabs', { count })}` : name;
          const glows = pane === 'chat' && chatSuggested && !selected;
          return (
            <button
              key={pane}
              ref={selected ? selectedTab : undefined}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={named && count === 0 ? undefined : label}
              aria-description={glows ? t('dock.chat.suggested') : undefined}
              title={named ? undefined : name}
              onClick={() => onShow(pane)}
              className={cn(
                TAB,
                'cursor-pointer hover:bg-accent/60',
                named
                  ? NAMED_TAB
                  : 'relative grid h-6 w-9 place-items-center [&_svg]:transition-transform',
                !named && count > 0 && '[&_svg]:-translate-x-1.5 [&_svg]:translate-y-1',
                selected && 'bg-accent',
                glows && SUGGESTED,
              )}
            >
              <Icon />
              {named && name}
              {count > 0 && (
                <span
                  aria-hidden
                  className={cn(
                    BADGE,
                    !named && 'absolute top-0 right-0',
                    selected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        ref={setNames}
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 flex w-max gap-1"
      >
        {DOCK_PANES.map((pane) => {
          const Icon = DOCK_ICONS[pane];
          return (
            <span key={pane} className={cn(TAB, NAMED_TAB)}>
              <Icon />
              {t(`dock.${pane}.title`)}
              {counts[pane] > 0 && <span className={BADGE}>{counts[pane]}</span>}
            </span>
          );
        })}
      </div>
    </div>
  );
}
