import type { AppView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { AppWindow, Earth } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSnapshot } from '../../app/OfficeHooks';
import { AppScreen } from '../apps/AppScreen';
import { UpdatedNote } from '../apps/UpdatedNote';
import { useOpenApp } from '../apps/useOpenApp';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { useDock } from './DockControl';
import { appTabs, useDockModels } from './DockTabs';

/**
 * The apps on the floor, a tab each: the floor's own and the global ones, which their tab marks as global. The tab shown
 * has the app as it is on this floor: its page or state, its commands and its lead.
 */
export function AppsDock({ floor }: { floor: FloorView }) {
  const models = useDockModels();
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const { dock, change } = useDock();
  const apps = appTabs(models, snapshot, floor.id);
  // The app on screen stays there until the person picks another or it is removed: a new app, or a new title, must not
  // put other commands under their pointer.
  const [held, setHeld] = useState<{ floor: string; picked: string | undefined; app: string }>();
  const kept = held && held.floor === floor.id && held.picked === dock.app ? held.app : dock.app;
  const shown = apps.find((app) => app.id === kept) ?? apps[0];
  if (shown && (held?.floor !== floor.id || held.picked !== dock.app || held.app !== shown.id))
    setHeld({ floor: floor.id, picked: dock.app, app: shown.id });
  const library = () => void navigate('/library?tab=apps');

  if (!shown) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
        <div className="flex max-w-sm flex-col items-center gap-3">
          <AppWindow className="size-8" />
          <p>{t('dock.apps.none', { floor: floor.name })}</p>
          <Button variant="outline" size="sm" onClick={library}>
            {t('apps.manage')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="tablist"
        aria-label={t('dock.apps.tabs')}
        className="flex gap-1 overflow-x-auto border-b px-1.5 py-1"
      >
        {apps.map((app) => (
          <button
            key={app.id}
            type="button"
            role="tab"
            aria-selected={app.id === shown.id}
            title={app.global ? t('apps.everyFloor') : undefined}
            onClick={() => change((now) => ({ ...now, app: app.id }))}
            className={cn(
              'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap hover:bg-accent/60',
              app.id === shown.id && 'bg-accent',
            )}
          >
            {app.title}
            {app.global && (
              <span className="flex items-center gap-0.5 rounded bg-primary/10 px-1 text-[0.625rem] leading-4 text-primary [&_svg]:size-3">
                <Earth aria-hidden />
                {t('dock.apps.global')}
              </span>
            )}
          </button>
        ))}
      </div>
      <DockedApp key={shown.id} app={shown} floor={floor} onLibrary={library} />
    </div>
  );
}

/** The app of the tab shown, as it was opened there. */
function DockedApp({
  app,
  floor,
  onLibrary,
}: {
  app: AppView;
  floor: FloorView;
  onLibrary(): void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const open = useOpenApp(app);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-clip p-3">
      <div className="relative min-h-10 shrink-0">
        <p className="line-clamp-2 text-sm wrap-anywhere text-muted-foreground short:sr-only">
          {open.app.description} ·{' '}
          {t(open.app.global ? 'apps.globalOn' : 'apps.onFloor', { floor: floor.name })}
        </p>
        <UpdatedNote open={open} />
      </div>
      <AppScreen
        open={open}
        floorId={floor.id}
        place="dock"
        onStarted={(taskId) => void navigate(`/floors/${floor.id}/tasks/${taskId}`)}
      >
        <Button variant="link" size="sm" className="shrink-0 self-start px-0" onClick={onLibrary}>
          {t('apps.manage')}
        </Button>
      </AppScreen>
    </div>
  );
}
