import { Building2, LayoutGrid, Maximize, Minus, Orbit, Plus, SquarePlus, UserX } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';

import type { StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { departmentGroups, floorActivity, loungeOf } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { keepPreference, keptPreference } from '../../app/Preferences';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { InfoTip } from '../../components/InfoTip';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { SurfaceLook } from '../../components/primitives/surface-look';
import { useDialogs } from '../../dialogs/DialogsContext';
import { useDock } from '../../dock/DockControl';
import { withPerson } from '../../dock/DockState';
import { BoardView } from './BoardView';
import { EntranceVisitors } from './EntranceVisitors';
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
  const furnished = floor.interview?.state !== 'pending' && floor.departments.length > 0;
  const future = look === 'future' && furnished;
  const office = look === 'office' && furnished;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:gap-3 sm:px-6">
        <div className="min-w-48 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <h1 className="truncate text-xl font-semibold">{floor.name}</h1>
            <InfoTip topic={floor.name}>{t('floor.about')}</InfoTip>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate font-mono text-xs text-muted-foreground">{floor.path}</p>
            <Badge variant="outline" title={t(floor.git ? 'floor.gitHint' : 'floor.notGitHint')}>
              {floor.git?.baseBranch
                ? t('floor.gitBranch', { branch: floor.git.baseBranch })
                : t(floor.git ? 'floor.git' : 'floor.notGit')}
            </Badge>
          </div>
          <FloorCounts floorId={floor.id} />
        </div>
        <Segmented type="single" value={look} onValueChange={chooseLook} aria-label={t('floor.look')}>
          <SegmentedItem value="office">
            <Building2 />
            {t('floor.office')}
          </SegmentedItem>
          <SegmentedItem value="board">
            <LayoutGrid />
            {t('floor.board')}
          </SegmentedItem>
          <SegmentedItem value="future">
            <Orbit />
            {t('floor.future')}
          </SegmentedItem>
        </Segmented>
        {lounge.length > 0 && (
          <Button
            variant="outline"
            title={t('floor.fireLoungeHint', { count: lounge.length })}
            onClick={() => openDialog({ kind: 'fireLounge', floorId: floor.id })}
          >
            <UserX />
            <span className="hidden xl:inline">{t('floor.fireLounge')}</span>
            <Badge variant="secondary">{lounge.length}</Badge>
          </Button>
        )}
        <Button variant="outline" onClick={() => openDialog({ kind: 'department', floorId: floor.id })}>
          <SquarePlus />
          {t('floor.addDepartment')}
        </Button>
        <Button onClick={() => openDialog({ kind: 'newTask', floorId: floor.id })}>
          <Plus />
          {t('floor.newTask')}
        </Button>
      </div>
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
                title={t('floor.sceneHint')}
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
      </SurfaceLook.Provider>
    </div>
  );
}

/** What the floor is doing now: tasks working, waiting for you and queued, and people without work. */
function FloorCounts({ floorId }: { readonly floorId: string }) {
  const { t } = useTranslation();
  const activity = floorActivity(useSnapshot(), floorId);
  const counts = [
    { key: 'floor.counts.working' as const, count: activity.working, tone: '' },
    { key: 'floor.counts.waiting' as const, count: activity.waiting, tone: 'text-warning' },
    { key: 'floor.counts.queued' as const, count: activity.queued, tone: '' },
    { key: 'floor.counts.idle' as const, count: activity.idle, tone: '' },
  ].filter((each) => each.count > 0);
  if (counts.length === 0) return <p className="text-xs text-muted-foreground">{t('floor.counts.none')}</p>;
  return (
    <ul aria-label={t('floor.counts.label')} className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
      {counts.map(({ key, count, tone }) => (
        <li key={key} className={tone}>
          {t(key, { count })}
        </li>
      ))}
    </ul>
  );
}
