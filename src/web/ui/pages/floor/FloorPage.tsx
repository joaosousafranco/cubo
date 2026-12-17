import { Building2, LayoutGrid, Maximize, Minus, Orbit, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import type { StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { departmentGroups, loungeOf, staffOnFloor } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { keepPreference, keptPreference } from '../../app/Preferences';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { SurfaceLook } from '../../components/primitives/surface-look';
import { useDialogs } from '../../dialogs/DialogsContext';
import { useChatSuggestionActions } from '../../dock/ChatSuggestion';
import { useDock } from '../../dock/DockControl';
import { withPerson } from '../../dock/DockState';
import { BoardView } from './BoardView';
import { EmptyFloorCard } from './EmptyFloorCard';
import { EntranceVisitors } from './EntranceVisitors';
import { FloorBar } from './FloorBar';
import { FloorWall } from './FloorWall';
import { FloorWhiteboard } from './FloorWhiteboard';
import { FutureView } from './FutureView';
import { layoutOffice } from './OfficeLayout';
import { OfficeScene } from './OfficeScene';
import { OnboardingInterview } from './OnboardingInterview';
import { QueueTray } from './QueueTray';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_FACTOR } from './SceneView';
import { useSceneNavigation } from './useSceneNavigation';

const LOOKS = ['office', 'board', 'future'] as const;

type Look = (typeof LOOKS)[number];

const isLook = (value: string | null): value is Look => LOOKS.some((look) => look === value);

const storedLook = (): Look => {
  const kept = keptPreference('floorLook');
  return isLook(kept) ? kept : 'office';
};

export function FloorPage() {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const { change: changeDock } = useDock();
  const { openDialog } = useDialogs();
  const [look, setLook] = useState<Look>(storedLook);
  const [board, setBoard] = useState(false);
  const [zoom, setZoom] = useState(1);
  const view = useRef<HTMLElement>(null);
  const { zoomBy, ...navigation } = useSceneNavigation(view, { zoom, setZoom });
  const groups = useMemo(() => (floor ? departmentGroups(snapshot, floor) : []), [snapshot, floor]);
  const lounge = useMemo(() => (floor ? loungeOf(snapshot, floor.id) : []), [snapshot, floor]);
  const layout = useMemo(() => layoutOffice(groups, lounge), [groups, lounge]);
  const { show: showSuggestion } = useChatSuggestionActions();
  /**
   * Nobody hired on a furnished floor: the Office and Board views say where to start (queued tasks, visitors and agent tabs
   * do not count). The Future view keeps its own look.
   */
  const furnished = floor !== undefined && floor.interview?.state !== 'pending' && floor.departments.length > 0;
  const empty = furnished && look !== 'future' && staffOnFloor(snapshot, floor.id).length === 0;
  const emptyOn = empty ? floor.id : undefined;
  useEffect(() => {
    showSuggestion(emptyOn);
    return () => showSuggestion(undefined);
  }, [emptyOn, showSuggestion]);

  if (!floor) return <Navigate to="/" replace />;

  const chooseLook = (value: string) => {
    if (!isLook(value)) return;
    keepPreference('floorLook', value);
    setLook(value);
  };
  /** Clicking someone follows them in their tab of the side pane, beside the floor's terminal and browser. */
  const openPerson = (person: StaffMemberView) => changeDock((now) => withPerson(now, person.id));
  /** The clock or the board, drawn in each view, opens the floor's whiteboard over the view. */
  const openBoard = () => setBoard(true);
  /**
   * The Future look shows the queue and the visitors in its own glass, so the plain ones stay out of it; whatever opens
   * from it (a person's hover card and what opens from there) takes its look.
   */
  const future = look === 'future' && furnished;
  const office = look === 'office' && furnished;

  return (
    <div className="@container flex h-full flex-col">
      <FloorBar floor={floor} loungeCount={lounge.length}>
        <Segmented type="single" value={look} onValueChange={chooseLook} aria-label={t('floor.look')}>
          <SegmentedItem value="office">
            <Building2 aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('floor.office')}</span>
          </SegmentedItem>
          <SegmentedItem value="board">
            <LayoutGrid aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('floor.board')}</span>
          </SegmentedItem>
          <SegmentedItem value="future">
            <Orbit aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('floor.future')}</span>
          </SegmentedItem>
        </Segmented>
      </FloorBar>
      <SurfaceLook.Provider value={future ? 'future' : undefined}>
        <div className="relative min-h-0 flex-1">
          {!future && <QueueTray floorId={floor.id} />}
          {floor.interview?.state === 'pending' ? (
            <OnboardingInterview key={floor.id} floor={floor} />
          ) : floor.departments.length === 0 ? (
            <div className="grid h-full place-items-center p-6">
              <p className="max-w-sm text-center text-muted-foreground">{t('floor.noDepartments')}</p>
            </div>
          ) : look === 'office' ? (
            <>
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
                  onHire={(departmentId) => openDialog({ kind: 'hire', floorId: floor.id, departmentId })}
                />
              </section>
              <div className="absolute right-4 bottom-4 flex items-center gap-1 rounded-lg border bg-card p-1 shadow-sm">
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
                  disabled={zoom <= MIN_ZOOM}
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
                <span className="w-10 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
                  {Math.round(zoom * 100)}%
                </span>
              </div>
            </>
          ) : look === 'future' ? (
            <FutureView floor={floor} groups={groups} lounge={lounge} onPerson={openPerson} onOpenBoard={openBoard} />
          ) : (
            <div className="h-full overflow-auto">
              <BoardView floor={floor} groups={groups} lounge={lounge} onPerson={openPerson} onOpenBoard={openBoard} />
            </div>
          )}
          {board && <FloorWhiteboard floor={floor} onClose={() => setBoard(false)} />}
          {/* The door and the wall share the corner, one above the other, so neither hides the other. */}
          <div className="absolute bottom-4 left-4 z-10 flex max-w-[calc(100%-2rem)] flex-col items-stretch gap-2">
            {!future && <EntranceVisitors floorId={floor.id} />}
            {office && <FloorWall floor={floor} />}
          </div>
        </div>
        {/* Its own row below the floor, so it never covers a floor control. */}
        {empty && <EmptyFloorCard floor={floor} />}
      </SurfaceLook.Provider>
    </div>
  );
}
