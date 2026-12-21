import type { StaffMemberView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Building2, LayoutGrid, Maximize, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useOfficeView } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDrawer } from '../../app/useDrawer';
import { useNarrowScreen } from '../../app/useNarrowScreen';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { useChatSuggestionActions } from '../../components/dock/ChatSuggestion';
import { useDock } from '../../components/dock/DockControl';
import { withPerson } from '../../components/dock/DockState';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { cn } from '../../components/primitives/utils';
import { BoardView } from './BoardView';
import { EmptyFloorCard } from './EmptyFloorCard';
import { EntranceVisitors } from './EntranceVisitors';
import { FloorBar } from './FloorBar';
import { FloorWall } from './FloorWall';
import { FloorWhiteboard } from './FloorWhiteboard';
import { NeedsYouButton, NeedsYouRail } from './NeedsYouRail';
import { layoutOffice } from './OfficeLayout';
import { OfficeScene } from './OfficeScene';
import { OnboardingInterview } from './OnboardingInterview';
import { QueueTray } from './QueueTray';
import { MAX_ZOOM, MIN_ZOOM, NARROW_MIN_ZOOM, ZOOM_FACTOR } from './SceneView';
import { useSceneNavigation } from './useSceneNavigation';
import { WallCounters } from './WallCounters';

const LOOKS = ['office', 'board'] as const;

type Look = (typeof LOOKS)[number];

const isLook = (value: string | null): value is Look => LOOKS.some((look) => look === value);

const lookOf = (kept: string | null): Look => (isLook(kept) ? kept : 'office');

/** The name the Needs-you rail's folded or open state is kept under in this browser. */
const RAIL = 'floorRail';

/** How long a person picked from the rail stays ringed in the scene or on the board. */
const HIGHLIGHT_MS = 6000;

/** The person picked from the rail, ringed for a while; picking again starts the while afresh. */
function useHighlight() {
  const [picked, setPicked] = useState<{ staffId: string } | undefined>(undefined);
  useEffect(() => {
    if (!picked) return;
    const timer = setTimeout(() => setPicked(undefined), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [picked]);
  const highlight = useCallback((staffId: string) => setPicked({ staffId }), []);
  return { highlighted: picked?.staffId, highlight };
}

export function FloorPage() {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const floor = useCurrentFloor();
  const { change: changeDock } = useDock();
  const { openDialog } = useDialogs();
  const preferences = useInjection(PreferencesService);
  const [look, setLook] = useState<Look>(() => lookOf(preferences.kept('floorLook')));
  const [board, setBoard] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [folded, setFolded] = useState(() => preferences.recall(RAIL) === 'folded');
  const [railOver, setRailOver] = useState(false);
  const { highlighted, highlight } = useHighlight();
  const drawer = useDrawer();
  const view = useRef<HTMLElement>(null);
  const needsYouButton = useRef<HTMLButtonElement>(null);
  const railId = useId();
  // Folding the rail or closing it over the view hands focus back to its button, once the page has drawn it.
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    needsYouButton.current?.focus();
  });
  // Below 640 px, 80% is as small as the scene goes: smaller, its words cannot be read.
  const minZoom = useNarrowScreen() ? NARROW_MIN_ZOOM : MIN_ZOOM;
  const { zoomBy, ...navigation } = useSceneNavigation(view, { zoom, setZoom, minZoom });
  // A screen that turns narrow with the scene zoomed out further brings it up to the narrow screen's smallest.
  useEffect(() => {
    if (zoom < minZoom) setZoom(minZoom);
  }, [zoom, minZoom]);
  // Each the last one while its people are the same, so the layout below is worked out again only when they change.
  const groups = useOfficeView((snapshot) =>
    floor ? selectors.departmentGroups(snapshot, floor) : [],
  );
  const lounge = useOfficeView((snapshot) => (floor ? selectors.loungeOf(snapshot, floor.id) : []));
  const layout = useMemo(() => layoutOffice(groups, lounge), [groups, lounge]);
  const { show: showSuggestion } = useChatSuggestionActions();
  /**
   * Nobody hired on a furnished floor: the Office and Board views say where to start (queued tasks, visitors and agent tabs
   * do not count).
   */
  const furnished =
    floor !== undefined && floor.interview?.state !== 'pending' && floor.departments.length > 0;
  const staffed = useOfficeView((snapshot) =>
    floor ? selectors.staffOnFloor(snapshot, floor.id).length > 0 : false,
  );
  const empty = furnished && !staffed;
  const emptyOn = empty ? floor.id : undefined;
  useEffect(() => {
    showSuggestion(emptyOn);
    return () => showSuggestion(undefined);
  }, [emptyOn, showSuggestion]);
  // A scene wider or taller than a narrow view opens on its middle, where the desks are, not on its empty corner; so does
  // the next floor's, when the user goes to another floor and the page stays.
  const scene = look === 'office' && furnished;
  const sceneFloor = scene ? floor.id : undefined;
  useEffect(() => {
    const element = view.current;
    if (!sceneFloor || !element) return;
    element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
  }, [sceneFloor]);

  if (!floor) return <Navigate to="/" replace />;

  const chooseLook = (value: string) => {
    if (!isLook(value)) return;
    preferences.keep('floorLook', value);
    setLook(value);
  };
  /** Clicking someone follows them in their tab of the side pane, beside the floor's terminal and browser. */
  const openPerson = (person: StaffMemberView) => changeDock((now) => withPerson(now, person.id));
  /** The clock or the board, drawn in each view, opens the floor's whiteboard over the view. */
  const openBoard = () => setBoard(true);
  /** Only the rail's own fold and dock buttons change the fold kept in this browser; a narrow window never does. */
  const fold = () => {
    preferences.remember(RAIL, 'folded');
    setFolded(true);
    setRailOver(false);
    restoreFocus.current = true;
  };
  /** The folded rail, opened over the view, docks beside it again for good; the rail moves focus to its own panel. */
  const dock = () => {
    preferences.remember(RAIL, 'open');
    setFolded(false);
    setRailOver(false);
  };
  /** The button opens the rail over the view, or closes it again; the fold the user chose stays as it was. */
  const openRail = () => setRailOver((open) => !open);
  const closeRail = () => {
    setRailOver(false);
    restoreFocus.current = true;
  };
  /**
   * A card picked in the rail rings its person where the view draws them and opens their tab in the side pane, which shows
   * the work that needs them first, so the floor and the ring stay in sight; a task nobody holds opens in the drawer.
   */
  const pick = (task: TaskView) => {
    setRailOver(false);
    const { staffId } = task;
    if (!staffId) {
      drawer.open({ taskId: task.id });
      return;
    }
    highlight(staffId);
    changeDock((now) => withPerson(now, staffId));
  };
  const office = look === 'office' && furnished;
  const onBoard =
    look === 'board' && floor.interview?.state !== 'pending' && floor.departments.length > 0;
  const railShown = (office || onBoard) && (!folded || railOver);

  return (
    <div className="@container flex h-full flex-col">
      <FloorBar floor={floor} loungeCount={lounge.length}>
        <Segmented
          type="single"
          value={look}
          onValueChange={chooseLook}
          aria-label={t('floor.look')}
        >
          <SegmentedItem value="office">
            <Building2 aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('floor.office')}</span>
          </SegmentedItem>
          <SegmentedItem value="board">
            <LayoutGrid aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('floor.board')}</span>
          </SegmentedItem>
        </Segmented>
      </FloorBar>
      <div data-floor-box className="relative flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1">
          {/* The board lays the queue out in its own page, above its clock; elsewhere it floats in the corner. */}
          {!onBoard && <QueueTray floorId={floor.id} />}
          {floor.interview?.state === 'pending' ? (
            <OnboardingInterview key={floor.id} floor={floor} />
          ) : floor.departments.length === 0 ? (
            <div className="grid h-full place-items-center p-6">
              <p className="max-w-sm text-center text-muted-foreground">
                {t('floor.noDepartments')}
              </p>
            </div>
          ) : look === 'office' ? (
            <section
              ref={view}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: the view scrolls and zooms from the keyboard
              tabIndex={0}
              aria-label={t('floor.sceneView')}
              aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - 0"
              aria-description={t('floor.sceneHint')}
              {...navigation}
              className="flex h-full cursor-grab touch-none overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing bg-[radial-gradient(circle_at_center,var(--color-accent)_1px,transparent_1px)] bg-[length:22px_22px] p-4 sm:p-6"
            >
              <OfficeScene
                floor={floor}
                layout={layout}
                zoom={zoom}
                onPerson={openPerson}
                onOpenBoard={openBoard}
                onOpenApp={(appId) => openDialog({ kind: 'app', appId })}
                onHire={(departmentId) =>
                  openDialog({ kind: 'hire', floorId: floor.id, departmentId })
                }
                highlight={highlighted}
              />
            </section>
          ) : (
            // A row is kept above the board for the Needs-you button wherever it shows, so it covers no card; while the rail
            // is open over the view, below the width it docks at, the board moves left of it.
            <div
              data-board-box
              className={cn(
                'h-full overflow-auto pt-10',
                !folded && '@4xl:pt-0',
                railOver && '@2xl:pr-80 @4xl:pr-0',
              )}
            >
              <BoardView
                floor={floor}
                groups={groups}
                lounge={lounge}
                onPerson={openPerson}
                onOpenBoard={openBoard}
                highlight={highlighted}
              />
            </div>
          )}
          {/*
          The door and the wall share the bottom-left corner, one above the other, so neither hides the other. Below the
          wide layout the zoom bar rides above them on the right, in one column, so the wall cannot cover it on a narrow
          screen; from the wide layout on, the column steps aside and each keeps its own corner. The whiteboard comes after
          the column, so Tab reaches the zoom bar first; its own z-30 keeps it on top.
        */}
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 flex max-h-[calc(100%-2rem)] min-h-0 flex-col items-end gap-2 lg:contents">
            {office && (
              <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-lg border bg-card p-1 shadow-sm lg:absolute lg:right-4 lg:bottom-4">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('floor.zoomIn')}
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => zoomBy(ZOOM_FACTOR)}
                >
                  <Plus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('floor.zoomOut')}
                  disabled={zoom <= minZoom}
                  onClick={() => zoomBy(1 / ZOOM_FACTOR)}
                >
                  <Minus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('floor.fit')}
                  disabled={zoom === 1}
                  onClick={() => setZoom(1)}
                >
                  <Maximize />
                </Button>
                <span
                  className="w-10 text-center text-xs tabular-nums text-muted-foreground"
                  aria-live="polite"
                >
                  {Math.round(zoom * 100)}%
                </span>
              </div>
            )}
            <div className="pointer-events-auto flex min-h-0 max-w-full flex-col items-stretch gap-2 self-start lg:absolute lg:bottom-4 lg:left-4 lg:z-10 lg:max-h-[calc(100%-2rem)] lg:max-w-[calc(100%-2rem)]">
              <EntranceVisitors floorId={floor.id} />
              {office && <FloorWall floor={floor} />}
            </div>
          </div>
          {(office || onBoard) && (
            // The rail open over the view, below the width it docks at, would cover the counters: they move left of it. On a
            // floor too narrow for the rail and its button side by side, the rail opens below the button and the counters,
            // which it would cover, step out while it is open.
            <div
              data-floor-signs
              className={cn(
                'pointer-events-none absolute top-3 right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2',
                railOver &&
                  '@2xl:right-[21rem] @2xl:max-w-[calc(100%-21.75rem)] @4xl:right-3 @4xl:max-w-[calc(100%-1.5rem)]',
              )}
            >
              {office && (
                <div data-counters-box className={cn('contents', railOver && '@max-2xl:hidden')}>
                  <WallCounters floorId={floor.id} />
                </div>
              )}
              <NeedsYouButton
                ref={needsYouButton}
                floorId={floor.id}
                folded={folded}
                expanded={railOver}
                controls={railShown ? railId : undefined}
                onOpen={openRail}
              />
            </div>
          )}
          {board && <FloorWhiteboard floor={floor} onClose={() => setBoard(false)} />}
        </div>
        {railShown && (
          <NeedsYouRail
            id={railId}
            floorId={floor.id}
            over={railOver}
            folded={folded}
            onPick={pick}
            onFold={fold}
            onDock={dock}
            onClose={closeRail}
          />
        )}
      </div>
      {/* Its own row below the floor, so it never covers a floor control. */}
      {empty && <EmptyFloorCard floor={floor} />}
    </div>
  );
}
