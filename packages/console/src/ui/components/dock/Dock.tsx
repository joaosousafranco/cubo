import { PanelRightClose } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DesignFocus } from '../../../domain/models/Designs';
import { useOfficeView } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { AppsDock } from './AppsDock';
import { BrowserDock } from './BrowserDock';
import { ChatDock } from './ChatDock';
import { useChatSuggested, useChatSuggestionActions } from './ChatSuggestion';
import { DesignsDock } from './DesignsDock';
import { useDock } from './DockControl';
import { DOCK_ICONS } from './DockIcons';
import { DockSections } from './DockSections';
import { DOCK_PANES, type DockPane, dockWidth, MIN_DOCK_WIDTH } from './DockState';
import { browserTabs, designTabs, paneTabCounts, terminalTabs, useDockModels } from './DockTabs';
import { PeopleDock } from './PeopleDock';
import { SUGGESTED } from './SuggestedStyle';
import { TerminalDock } from './TerminalDock';
import { useDesignArrivals } from './useDesignArrivals';

const STEP = 24;

/**
 * The pane on the right with the floor's terminal, browser, chat, the people the user follows, the floor's apps and the
 * mock-ups and decks agents drew. It opens on the pane chosen, takes the width it is dragged to (or moved to with the
 * arrow keys), and remembers both; Ctrl+` opens and closes the terminal. Its sections are named when the names fit
 * in the width the pane really has, and show only their icons and badges when they do not (see DockSections).
 */
export function Dock() {
  const models = useDockModels();
  const { t } = useTranslation();
  const floor = useCurrentFloor();
  const { dock, change } = useDock();
  // Only the counts the pane shows: it draws again when they change, not on every change of the office.
  const tabs = useOfficeView((snapshot) => {
    if (!floor) return undefined;
    // Tabs agents opened on this floor, so a closed dock still shows where they work.
    const byAgents = (list: readonly { openedBy: { kind: string } }[]) =>
      list.filter((tab) => tab.openedBy.kind === 'agent').length;
    return {
      agents: {
        terminal: byAgents(terminalTabs(snapshot, floor.id)),
        browser: byAgents(browserTabs(snapshot, floor.id)),
        chat: 0,
        people: 0,
        apps: 0,
        designs: designTabs(models, snapshot, dock, floor.id, 'mockup').length,
        presentations: designTabs(models, snapshot, dock, floor.id, 'deck').length,
      },
      counts: paneTabCounts(models, snapshot, dock, floor.id),
    };
  });
  const [focus, setFocus] = useState<Readonly<Record<string, DesignFocus>>>({});
  const focusOn = (designId: string, at: DesignFocus) =>
    setFocus((now) => ({ ...now, [designId]: at }));
  useDesignArrivals(floor?.id);
  const suggested = useChatSuggested();
  const { end: endSuggestion } = useChatSuggestionActions();
  const floorId = floor?.id;
  // The chat open on a floor, by any route, ends the suggestion there for good.
  useEffect(() => {
    if (floorId && dock.open && dock.pane === 'chat') endSuggestion(floorId);
  }, [floorId, dock.open, dock.pane, endSuggestion]);
  useEffect(() => {
    const toggle = (event: globalThis.KeyboardEvent) => {
      if (!event.ctrlKey || event.key !== '`') return;
      event.preventDefault();
      change((now) =>
        now.open && now.pane === 'terminal'
          ? { ...now, open: false }
          : { ...now, open: true, pane: 'terminal' },
      );
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, [change]);

  if (!floor || !tabs) return null;

  const show = (pane: DockPane) => change((now) => ({ ...now, open: true, pane }));
  const resizeTo = (width: number) =>
    change((now) => ({ ...now, width: dockWidth(width, window.innerWidth) }));

  if (!dock.open) {
    const agentTabs = tabs.agents;
    return (
      <nav aria-label={t('dock.title')} className="hidden flex-col gap-1 border-l p-1 md:flex">
        {DOCK_PANES.map((pane) => {
          const Icon = DOCK_ICONS[pane];
          const count = agentTabs[pane];
          const label =
            count > 0
              ? `${t(`dock.${pane}.open`)}: ${t('dock.agentTabs', { count })}`
              : t(`dock.${pane}.open`);
          const glows = pane === 'chat' && suggested;
          return (
            <Button
              key={pane}
              variant="ghost"
              size="icon"
              aria-label={label}
              aria-description={glows ? t('dock.chat.suggested') : undefined}
              title={label}
              onClick={() => show(pane)}
              className={cn('relative', glows && SUGGESTED)}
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
          <DockSections
            pane={dock.pane}
            counts={tabs.counts}
            onShow={show}
            chatSuggested={suggested}
          />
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
          <DesignsDock
            key="presentations"
            floor={floor}
            kind="deck"
            focus={focus}
            onFocus={focusOn}
          />
        )}
      </div>
    </aside>
  );
}
