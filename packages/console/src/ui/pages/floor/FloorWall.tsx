import type { AppView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  ArrowRightLeft,
  ChevronDown,
  Keyboard,
  Lamp,
  type LucideIcon,
  Monitor,
  NotebookPen,
  Pin,
  Plus,
  Timer,
  Users,
} from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Apps, MAX_WALL_SCREENS } from '../../../domain/models/Apps';
import { FLOOR_CUES, type FloorCue, LivingFloor } from '../../../domain/models/LivingFloor';
import { SIGN_STATES, WORK_POSES } from '../../../domain/models/WorkSign';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from '../../app/OfficeHooks';
import { CreateAppForm } from '../../components/apps/CreateAppForm';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { Button } from '../../components/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/primitives/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/primitives/popover';
import { Tooltip } from '../../components/primitives/tooltip';
import { SIGN_HUE, SIGN_ICON } from './WorkSignMark';

/** The name the wall's open or closed state is kept under in this browser. */
const WALL = 'floorWall';

const CUE_ICONS: Readonly<Record<FloorCue, LucideIcon>> = {
  pose: Keyboard,
  light: Lamp,
  handoff: ArrowRightLeft,
  clock: Timer,
  whiteboard: NotebookPen,
  screen: Monitor,
  huddle: Users,
};

/** What each cue on the floor means, in words, for anyone who cannot or would rather not read the drawing. */
function Legend() {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
          {t('living.legend')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 p-3">
        <h3 className="mb-2 text-sm font-medium">{t('living.legendTitle')}</h3>
        <ul className="flex flex-col gap-2 text-xs">
          {FLOOR_CUES.map((cue) => {
            const Icon = CUE_ICONS[cue];
            return (
              <li key={cue} className="flex gap-2">
                <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="font-medium">{t(`living.cue.${cue}`)}</span>
                  {' · '}
                  {t(`living.cueHint.${cue}`)}
                </span>
              </li>
            );
          })}
        </ul>
        <ul
          aria-label={t('living.signs')}
          className="mt-3 grid grid-cols-2 gap-1.5 border-t pt-3 text-xs"
        >
          {SIGN_STATES.map((state) => {
            const Icon = SIGN_ICON[state];
            return (
              <li key={state} data-legend={state} className="flex items-center gap-1.5">
                <Icon
                  className="size-3.5 shrink-0"
                  style={{ color: SIGN_HUE[state] }}
                  aria-hidden
                />
                {t(`state.${state}`)}
              </li>
            );
          })}
          {WORK_POSES.map((pose) => {
            const Icon = SIGN_ICON[pose];
            return (
              <li key={pose} data-legend={pose} className="flex items-center gap-1.5">
                <Icon
                  className="size-3.5 shrink-0"
                  style={{ color: SIGN_HUE.working }}
                  aria-hidden
                />
                {t(`living.pose.${pose}`)}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Puts an app on the floor from its wall: a copy of an app of another floor without one of its name here, a new one made
 * from a description (on this floor unless the user picks another), or a way to the Library's apps. A failed copy shows
 * the office's usual error, and a copy that cannot be sent says so; while a copy runs, the copy entries are disabled so a second pick sends nothing.
 */
function AddApp({ floorId }: { floorId: string }) {
  const floorApps = useInjection(Apps);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const copyable = floorApps.copyableTo(useSnapshot(), floorId);
  const [creating, setCreating] = useState(false);
  const closeCreate = useCallback(() => setCreating(false), []);
  // The dialog opens from a menu entry that is gone by the time it closes, so focus goes back to the + by hand.
  const trigger = useRef<HTMLButtonElement>(null);
  const focusTrigger = (event: Event) => {
    event.preventDefault();
    trigger.current?.focus();
  };
  const [copying, setCopying] = useState(false);
  const copy = async (appId: string) => {
    setCopying(true);
    try {
      await run('apps.copy', { appId, floorId });
    } catch {
      toast.error(t('apps.wall.copyFailed'));
    } finally {
      setCopying(false);
    }
  };
  const label = t('apps.wall.add');
  return (
    <>
      <DropdownMenu>
        <Tooltip content={label}>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} variant="ghost" size="icon-sm" aria-label={label}>
              <Plus />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          className="max-h-(--radix-dropdown-menu-content-available-height) max-w-72 overflow-y-auto"
        >
          <DropdownMenuLabel>{t('apps.wall.copyFrom')}</DropdownMenuLabel>
          {copyable.length === 0 ? (
            <p className="px-2 pb-1.5 text-xs text-muted-foreground">
              {t('apps.wall.nothingToCopy')}
            </p>
          ) : (
            copyable.map(({ app, floor }) => (
              <DropdownMenuItem
                key={app.id}
                disabled={copying}
                aria-label={t('apps.wall.copyEntry', { title: app.title, floor: floor.name })}
                onSelect={() => void copy(app.id)}
              >
                <Monitor className="shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{app.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {t('apps.wall.fromFloor', { floor: floor.name })}
                  </span>
                </span>
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            {t('apps.wall.create')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void navigate('/library?tab=apps')}>
            {t('apps.manage')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent aria-describedby={undefined} onCloseAutoFocus={focusTrigger}>
          <DialogHeader>
            <DialogTitle>{t('apps.add')}</DialogTitle>
          </DialogHeader>
          {creating && (
            <CreateAppForm
              floorId={floorId}
              onDone={closeCreate}
              className="border-0 bg-transparent p-0"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Hangs an app on the floor's wall as a screen, or takes it down. When the wall is full, an app not on it cannot be hung:
 * the pin stays reachable and says why. A second press while the first is sent does nothing.
 */
function WallPin({ app, floorId, full }: { app: AppView; floorId: string; full: boolean }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [sending, setSending] = useState(false);
  const onWall = app.wallFloors?.includes(floorId) === true;
  const blocked = !onWall && full;
  const label = blocked
    ? t('apps.wall.full')
    : t(onWall ? 'apps.wall.takeDown' : 'apps.wall.hang', { title: app.title });
  const toggle = async () => {
    if (blocked || sending) return;
    setSending(true);
    try {
      await run('apps.setOnWall', { appId: app.id, floorId, onWall: !onWall });
    } catch {
      toast.error(t('apps.wall.failed'));
    } finally {
      setSending(false);
    }
  };
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={blocked ? `${label}: ${app.title}` : label}
        aria-pressed={onWall}
        aria-disabled={blocked || sending}
        onClick={() => void toggle()}
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-pressed:text-primary"
      >
        <Pin className={onWall ? 'size-3.5 fill-current' : 'size-3.5'} aria-hidden />
      </button>
    </Tooltip>
  );
}

/**
 * The floor's wall, beside the drawing: the legend that reads the scene's cues in words, who hands work to whom, who
 * works together, and the app screens open on the floor. The clock and the whiteboard themselves are drawn in the scene.
 */
export function FloorWall({ floor }: { floor: FloorView }) {
  const livingFloor = useInjection(LivingFloor);
  const floorApps = useInjection(Apps);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const preferences = useInjection(PreferencesService);
  const [open, setOpen] = useState(() => preferences.recall(WALL) !== 'closed');
  const toggle = () => {
    preferences.remember(WALL, open ? 'closed' : 'open');
    setOpen(!open);
  };
  const lines = livingFloor.handoffs(snapshot, floor.id);
  const groups = livingFloor.huddles(snapshot, floor.id);
  const screens = floorApps.appsOn(snapshot, floor.id);
  const hung = floorApps.wallAppsOn(snapshot, floor.id).length;
  const { openDialog } = useDialogs();
  const hasBody = screens.length > 0 || lines.length > 0 || groups.length > 0;
  return (
    <section
      aria-label={t('living.wall')}
      className="flex min-h-0 w-72 max-w-full flex-col rounded-lg border bg-card/95 text-sm shadow-sm backdrop-blur"
    >
      <div className="flex shrink-0 items-center gap-1 px-2 py-1">
        <h2 className="flex-1 px-1 text-xs font-medium text-muted-foreground">
          {t('living.wall')}
        </h2>
        <Legend />
        <AddApp floorId={floor.id} />
        {hasBody && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={open}
            aria-label={open ? t('living.hide') : t('living.show')}
            onClick={toggle}
          >
            <ChevronDown className={open ? undefined : 'rotate-180'} />
          </Button>
        )}
      </div>
      {open && hasBody && (
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain border-t p-3">
          {screens.length > 0 && (
            <section aria-label={t('apps.screens')} className="rounded-md border bg-background p-2">
              <h3 className="mb-1 text-[11px] font-medium text-muted-foreground">
                {t('apps.screens')}
              </h3>
              <ul className="grid grid-cols-2 gap-1.5">
                {screens.map((app) => (
                  <li key={app.id} className="flex min-w-0 items-start rounded border bg-muted/40">
                    <button
                      type="button"
                      aria-label={t('apps.screen', { title: app.title })}
                      onClick={() => openDialog({ kind: 'app', appId: app.id })}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col rounded p-1.5 text-left hover:bg-accent"
                    >
                      <span className="flex items-center gap-1 text-xs font-medium">
                        <Monitor className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{app.title}</span>
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {app.stateMark?.line || t('apps.noState')}
                      </span>
                    </button>
                    <WallPin app={app} floorId={floor.id} full={hung >= MAX_WALL_SCREENS} />
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {t('apps.wall.count', { count: hung, max: MAX_WALL_SCREENS })}
              </p>
            </section>
          )}
          {(lines.length > 0 || groups.length > 0) && (
            <ul className="flex flex-col gap-1 text-xs">
              {lines.map((line) => (
                <li key={`${line.from.id}>${line.to.id}`} className="flex gap-1.5">
                  <ArrowRightLeft
                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  {t('living.handoff', {
                    from: line.from.name,
                    to: line.to.name,
                    title: line.title,
                  })}
                </li>
              ))}
              {groups.map((group) => (
                <li key={group.task.id} className="flex gap-1.5">
                  <Users className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  {t('living.huddle', {
                    people: group.people.map((person) => person.name).join(', '),
                    title: group.task.title,
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
