import { PanelRightClose } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DesignFocus } from '../../domain/models/Designs';
import { useSnapshot } from '../app/OfficeHooks';
import { useCurrentFloor } from '../app/useCurrentFloor';
import { Button } from '../components/primitives/button';
import { cn } from '../components/primitives/utils';
import { AppsDock } from './AppsDock';
import { BrowserDock } from './BrowserDock';
import { ChatDock } from './ChatDock';
import { DesignsDock } from './DesignsDock';
import { useDock } from './DockControl';
import { DOCK_ICONS } from './DockIcons';
import { DOCK_PANES, type DockPane, dockShowsNames, dockWidth, MIN_DOCK_WIDTH } from './DockState';
import { browserTabs, designTabs, paneTabCounts, terminalTabs } from './DockTabs';
import { PeopleDock } from './PeopleDock';
import { TerminalDock } from './TerminalDock';
import { useDesignArrivals } from './useDesignArrivals';

const STEP = 24;

/**
 * The pane on the right with the floor's terminal, browser, chat, the people the user follows, the floor's apps and the
 * mock-ups and decks agents drew. It opens on the pane chosen, takes the width it is dragged to (or moved to with the
 * arrow keys), and remembers both; Ctrl+` opens and closes the terminal. A pane too narrow to name its sections shows
 * only their icons and badges, and the section shown is always scrolled into view.
 */
export function Dock() {
  const { t } = useTranslation();
  const floor = useCurrentFloor();
  const snapshot = useSnapshot();
  const { dock, change } = useDock();
  const [focus, setFocus] = useState<Readonly<Record<string, DesignFocus>>>({});
  const focusOn = (designId: string, at: DesignFocus) => setFocus((now) => ({ ...now, [designId]: at }));
  useDesignArrivals(floor?.id);
  const selectedTab = useRef<HTMLButtonElement>(null);
  const named = dockShowsNames(dock.width);

  // The section shown moves whenever the pane opens, shows another section or changes how it shows them.
  useEffect(() => {
    selectedTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [dock.open, dock.pane, named]);

  useEffect(() => {
    const toggle = (event: globalThis.KeyboardEvent) => {
      if (!event.ctrlKey || event.key !== '`') return;
      event.preventDefault();
      change((now) =>
        now.open && now.pane === 'terminal' ? { ...now, open: false } : { ...now, open: true, pane: 'terminal' },
      );
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, [change]);

  if (!floor) return null;

  const show = (pane: DockPane) => change((now) => ({ ...now, open: true, pane }));
  const resizeTo = (width: number) => change((now) => ({ ...now, width: dockWidth(width, window.innerWidth) }));

  if (!dock.open) {
    // Tabs agents opened on this floor, so a closed dock still shows where they work.
    const byAgents = (tabs: readonly { openedBy: { kind: string } }[]) =>
      tabs.filter((tab) => tab.openedBy.kind === 'agent').length;
    const agentTabs = {
      terminal: byAgents(terminalTabs(snapshot, floor.id)),
      browser: byAgents(browserTabs(snapshot, floor.id)),
      chat: 0,
      people: 0,
      apps: 0,
      designs: designTabs(snapshot, dock, floor.id, 'mockup').length,
      presentations: designTabs(snapshot, dock, floor.id, 'deck').length,
    };
    return (
      <nav aria-label={t('dock.title')} className="hidden flex-col gap-1 border-l p-1 md:flex">
        {DOCK_PANES.map((pane) => {
          const Icon = DOCK_ICONS[pane];
          const count = agentTabs[pane];
          const label =
            count > 0 ? `${t(`dock.${pane}.open`)}: ${t('dock.agentTabs', { count })}` : t(`dock.${pane}.open`);
          return (
            <Button
              key={pane}
              variant="ghost"
              size="icon"
              aria-label={label}
              title={label}
              onClick={() => show(pane)}
              className="relative"
            >
              <Icon />
              {count > 0 && (
                <span
                  aria-hidden
                  className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] leading-4 font-semibold text-primary-foreground"
                >
                  {count}
                </span>
              )}
            </Button>
          );
        })}
      </nav>
    );
  }

  const openTabs = paneTabCounts(snapshot, dock, floor.id);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    const startX = event.clientX;
    const startWidth = dock.width;
    handle.setPointerCapture?.(event.pointerId);
    const move = (moved: globalThis.PointerEvent) => resizeTo(startWidth + startX - moved.clientX);
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
  };

  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: STEP, ArrowRight: -STEP }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    resizeTo(dock.width + by);
  };

  return (
    <aside
      aria-label={t('dock.title')}
      className="relative flex shrink-0 border-l bg-background max-lg:absolute max-lg:inset-0 max-lg:z-30 max-lg:w-full! max-lg:border-l-0"
      style={{ width: dock.width }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable splitter has no semantic element; hr cannot take focus or pointer drags */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('dock.resize')}
        aria-valuemin={MIN_DOCK_WIDTH}
        aria-valuenow={dock.width}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={keyResize}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize outline-none hover:bg-primary/20 focus-visible:bg-primary/30 max-lg:hidden"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b px-1.5 py-1">
          <div
            role="tablist"
            aria-label={t('dock.title')}
            className={cn('flex min-w-0 flex-1 overflow-x-auto', named ? 'gap-1' : 'gap-0.5')}
          >
            {DOCK_PANES.map((pane) => {
              const Icon = DOCK_ICONS[pane];
              const count = openTabs[pane];
              const selected = dock.pane === pane;
              const name = t(`dock.${pane}.title`);
              const label = count > 0 ? `${name}, ${t('dock.openTabs', { count })}` : name;
              return (
                <button
                  key={pane}
                  ref={selected ? selectedTab : undefined}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={named && count === 0 ? undefined : label}
                  title={named ? undefined : name}
                  onClick={() => show(pane)}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-md text-xs font-medium whitespace-nowrap hover:bg-accent/60 [&_svg]:size-3.5',
                    named
                      ? 'flex items-center gap-1.5 px-2 py-1'
                      : 'relative grid h-6 w-9 place-items-center [&_svg]:transition-transform',
                    !named && count > 0 && '[&_svg]:-translate-x-1.5 [&_svg]:translate-y-1',
                    selected && 'bg-accent',
                  )}
                >
                  <Icon />
                  {named && name}
                  {count > 0 && (
                    <span
                      aria-hidden
                      className={cn(
                        'grid min-w-4 place-items-center rounded-full px-1 text-[0.625rem] leading-4 font-semibold tabular-nums',
                        !named && 'absolute top-0 right-0',
                        selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('dock.close')}
            title={t('dock.close')}
            onClick={() => change((now) => ({ ...now, open: false }))}
          >
            <PanelRightClose />
          </Button>
        </div>
        {dock.pane === 'terminal' && <TerminalDock floor={floor} />}
        {dock.pane === 'browser' && <BrowserDock floor={floor} />}
        {dock.pane === 'chat' && <ChatDock floor={floor} />}
        {dock.pane === 'people' && <PeopleDock floor={floor} />}
        {dock.pane === 'apps' && <AppsDock floor={floor} />}
        {dock.pane === 'designs' && (
          <DesignsDock key="designs" floor={floor} kind="mockup" focus={focus} onFocus={focusOn} />
        )}
        {dock.pane === 'presentations' && (
          <DesignsDock key="presentations" floor={floor} kind="deck" focus={focus} onFocus={focusOn} />
        )}
      </div>
    </aside>
  );
}
