import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { CircleHelp, EllipsisVertical, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useMatch, useNavigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { Tooltip } from '../../components/primitives/tooltip';
import { cn } from '../../components/primitives/utils';
import { useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { useTravel } from './FloorDoors';

/** What a dragged floor carries: its id. */
const FLOOR_DRAG = 'application/x-cubo-floor';

function FloorButton({
  floor,
  level,
  current,
  collapsed,
  called,
  onCall,
  top,
  onMove,
}: {
  floor: FloorView;
  level: number;
  /** The highest level in the lift. */
  top: number;
  /** Moves a floor (this one, or one dropped on it) to a level, 1 being the ground floor. */
  onMove: (floorId: string, level: number) => void;
  current: boolean;
  collapsed: boolean;
  /** Whether the user pressed it and the lift is on its way. */
  called: boolean;
  onCall: () => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  const travel = useTravel();
  const navigate = useNavigate();
  const activity = selectors.floorActivity(snapshot, floor.id);
  const to = `/floors/${floor.id}`;
  // A plain click rides the lift; one with a modifier opens the floor as a link does.
  const ride = (event: React.MouseEvent) => {
    if (
      current ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onCall();
    travel({ n: level, name: floor.name }, () => navigate(to));
  };
  const keys = (event: React.KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const next = level + (event.key === 'ArrowUp' ? 1 : -1);
    if (next >= 1 && next <= top) onMove(floor.id, next);
  };
  const drop = (event: React.DragEvent) => {
    const dragged = event.dataTransfer.getData(FLOOR_DRAG);
    if (!dragged || dragged === floor.id) return;
    event.preventDefault();
    onMove(dragged, level);
  };
  return (
    <li
      className="group relative"
      draggable={!collapsed}
      onDragStart={(event) => event.dataTransfer.setData(FLOOR_DRAG, floor.id)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={drop}
    >
      <Tooltip content={collapsed ? floor.name : floor.path}>
        <NavLink
          to={to}
          onClick={ride}
          onKeyDown={keys}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          aria-current={current ? 'page' : undefined}
          aria-label={collapsed ? floor.name : undefined}
          className={cn(
            'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-rail-foreground/80 transition-colors hover:bg-rail-foreground/10',
            current && 'bg-rail-foreground/12 text-rail-foreground',
            collapsed && 'justify-center px-0',
          )}
        >
          <span
            className={cn(
              'relative grid size-8 shrink-0 place-items-center rounded-md border border-rail-foreground/20 font-display text-sm font-semibold',
              current && 'border-primary bg-primary text-primary-foreground',
              called && 'elevator-called border-primary',
            )}
          >
            {level}
            {collapsed && activity.needsYou + activity.failed > 0 && (
              <span
                aria-hidden
                className="absolute -top-1 -right-1 size-2.5 rounded-full bg-warning ring-2 ring-rail"
              />
            )}
          </span>
          <span className={cn('min-w-0 flex-1', collapsed && 'hidden')}>
            <span className="block truncate text-sm font-medium">{floor.name}</span>
            <span className="flex flex-wrap gap-x-2 text-[11px] text-rail-foreground/80">
              {activity.working > 0 && (
                <span>{t('elevator.working', { count: activity.working })}</span>
              )}
              {activity.needsYou > 0 && (
                // Amber text does not reach 4.5:1 on the light rail or on the current floor's tint: there it takes the
                // row's ink, and the amber dot keeps the meaning.
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    current ? 'text-rail-foreground' : 'dark:text-warning',
                  )}
                >
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
                  {t('elevator.needsYou', { count: activity.needsYou })}
                </span>
              )}
              {activity.failed > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full bg-destructive"
                  />
                  {t('elevator.failed', { count: activity.failed })}
                </span>
              )}
              {activity.queued > 0 && (
                <span>{t('elevator.queued', { count: activity.queued })}</span>
              )}
            </span>
          </span>
        </NavLink>
      </Tooltip>
      {!collapsed && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${t('elevator.floorMenu')}: ${floor.name}`}
              className="absolute top-1/2 right-1 -translate-y-1/2 text-rail-foreground/70 opacity-0 hover:bg-rail-foreground/10 hover:text-rail-foreground group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            >
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start">
            <DropdownMenuItem
              onSelect={() => openDialog({ kind: 'renameFloor', floorId: floor.id })}
            >
              {t('elevator.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => openDialog({ kind: 'floorSettings', floorId: floor.id })}
            >
              {t('elevator.settings')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={level >= top} onSelect={() => onMove(floor.id, level + 1)}>
              {t('elevator.moveUp')}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={level <= 1} onSelect={() => onMove(floor.id, level - 1)}>
              {t('elevator.moveDown')}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => openDialog({ kind: 'closeFloor', floorId: floor.id })}
            >
              {t('elevator.close')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** The way into the docs, pinned below the floors: the whole label, or only the icon (named, with a tooltip) when folded. */
function DocsLink({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const current = useMatch('/docs/*') !== null;
  return (
    <div className="mt-auto border-t border-rail-foreground/15 pt-2">
      <Tooltip content={t('nav.docs')}>
        <NavLink
          to="/docs"
          aria-label={collapsed ? t('nav.docs') : undefined}
          // A string, not NavLink's function: the tooltip's trigger merges its own class into it.
          className={cn(
            'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium text-rail-foreground/80 transition-colors hover:bg-rail-foreground/10 hover:text-rail-foreground',
            current && 'bg-rail-foreground/12 text-rail-foreground',
            collapsed && 'justify-center px-0',
          )}
        >
          <CircleHelp aria-hidden className="size-5 shrink-0" />
          <span className={cn('truncate', collapsed && 'hidden')}>{t('nav.docs')}</span>
        </NavLink>
      </Tooltip>
    </div>
  );
}

/**
 * The floors of the office, top floor first, like the buttons of a lift. Beside the page it can collapse to their numbers,
 * and stays as the user left it; in the menu it shows whole.
 */
export function Elevator({
  className,
  collapsible = false,
}: {
  className?: string;
  collapsible?: boolean;
}) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const current = useCurrentFloor();
  const { openDialog } = useDialogs();
  const { run } = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const [folded, setFolded] = useState(() => preferences.kept('elevator') === 'collapsed');
  const [called, setCalled] = useState<string>();
  useEffect(() => {
    if (called !== undefined && called === current?.id) setCalled(undefined);
  }, [called, current?.id]);
  const collapsed = collapsible && folded;
  const fold = () => {
    preferences.keep('elevator', collapsed ? 'expanded' : 'collapsed');
    setFolded(!collapsed);
  };
  const floors = snapshot.floors.map((floor, index) => ({ floor, level: index + 1 })).reverse();
  const quiet = 'text-rail-foreground/80 hover:bg-rail-foreground/10 hover:text-rail-foreground';
  return (
    <aside
      className={cn(
        'flex w-60 shrink-0 flex-col gap-3 overflow-hidden border-r bg-rail p-3 text-rail-foreground transition-[width] duration-200 motion-reduce:transition-none',
        collapsed && 'w-16 px-2',
        className,
      )}
      aria-label={t('elevator.title')}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-1 px-1 pt-1',
          collapsed && 'flex-col px-0',
        )}
      >
        <h2
          className={cn(
            'truncate text-xs font-semibold tracking-widest whitespace-nowrap text-rail-foreground/80 uppercase',
            collapsed && 'sr-only',
          )}
        >
          {t('elevator.title')}
        </h2>
        <div className={cn('flex items-center gap-0.5', collapsed && 'flex-col')}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('elevator.addFloor')}
            title={t('elevator.addFloor')}
            className={quiet}
            onClick={() => openDialog({ kind: 'addFloor' })}
          >
            <Plus />
          </Button>
          {collapsible && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t(collapsed ? 'elevator.expand' : 'elevator.collapse')}
              title={t(collapsed ? 'elevator.expand' : 'elevator.collapse')}
              aria-expanded={!collapsed}
              className={cn(quiet, collapsed && 'order-first')}
              onClick={fold}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          )}
        </div>
      </div>
      <ul
        className="flex flex-col gap-1 overflow-y-auto"
        title={collapsed ? undefined : t('elevator.moveHint')}
      >
        {floors.map(({ floor, level }) => (
          <FloorButton
            key={floor.id}
            floor={floor}
            level={level}
            current={floor.id === current?.id}
            collapsed={collapsed}
            called={floor.id === called}
            onCall={() => setCalled(floor.id)}
            top={floors.length}
            onMove={(floorId, to) => void run('floors.move', { floorId, to: to - 1 })}
          />
        ))}
      </ul>
      <DocsLink collapsed={collapsed} />
    </aside>
  );
}
