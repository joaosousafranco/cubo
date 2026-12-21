import type { StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Building2, LayoutGrid, Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useOfficeView } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { useChatSuggestionActions } from '../../components/dock/ChatSuggestion';
import { useDock } from '../../components/dock/DockControl';
import { withPerson } from '../../components/dock/DockState';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { BoardView } from './BoardView';
import { EmptyFloorCard } from './EmptyFloorCard';
import { EntranceVisitors } from './EntranceVisitors';
import { FloorBar } from './FloorBar';
import { FloorWall } from './FloorWall';
import { FloorWhiteboard } from './FloorWhiteboard';
import { layoutOffice } from './OfficeLayout';
import { OfficeScene } from './OfficeScene';
import { OnboardingInterview } from './OnboardingInterview';
import { QueueTray } from './QueueTray';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_FACTOR } from './SceneView';
import { useSceneNavigation } from './useSceneNavigation';

const LOOKS = ['office', 'board'] as const;

type Look = (typeof LOOKS)[number];

const isLook = (value: string | null): value is Look => LOOKS.some((look) => look === value);

const lookOf = (kept: string | null): Look => (isLook(kept) ? kept : 'office');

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
  const view = useRef<HTMLElement>(null);
  const { zoomBy, ...navigation } = useSceneNavigation(view, { zoom, setZoom });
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
  const office = look === 'office' && furnished;
  const onBoard =
    look === 'board' && floor.interview?.state !== 'pending' && floor.departments.length > 0;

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
      <div className="relative min-h-0 flex-1">
        {/* The board lays the queue out in its own page, above its clock; elsewhere it floats in the corner. */}
        {!onBoard && <QueueTray floorId={floor.id} />}
        {floor.interview?.state === 'pending' ? (
          <OnboardingInterview key={floor.id} floor={floor} />
        ) : floor.departments.length === 0 ? (
          <div className="grid h-full place-items-center p-6">
            <p className="max-w-sm text-center text-muted-foreground">{t('floor.noDepartments')}</p>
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
            />
          </section>
        ) : (
          <div className="h-full overflow-auto">
            <BoardView
              floor={floor}
              groups={groups}
              lounge={lounge}
              onPerson={openPerson}
              onOpenBoard={openBoard}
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
        {board && <FloorWhiteboard floor={floor} onClose={() => setBoard(false)} />}
      </div>
      {/* Its own row below the floor, so it never covers a floor control. */}
      {empty && <EmptyFloorCard floor={floor} />}
    </div>
  );
}
