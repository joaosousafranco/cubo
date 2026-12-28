import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { PanelRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Apps } from '../../../domain/models/Apps';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../dialogs/DialogsContext';
import { useDock } from '../dock/DockControl';
import { withApp } from '../dock/DockState';
import { Button } from '../primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { cn } from '../primitives/utils';
import { AppDescription } from './AppDescription';
import { AppScreen } from './AppScreen';
import { UpdatedNote } from './UpdatedNote';
import { useOpenApp } from './useOpenApp';
import { WallSwitch } from './WallSwitch';

/**
 * An app's screen on the floor it is used on (the floor the user is on, for a global app): its page with its live state,
 * its commands and its lead.
 */
export function AppScreenDialog({ appId }: { appId: string }) {
  const found = useSnapshot().apps.find((each) => each.id === appId);
  // Its title, for saying which app went when it is removed while open.
  const [seen, setSeen] = useState(found?.title);
  if (found && found.title !== seen) setSeen(found.title);
  if (found) return <OpenedApp key={found.id} found={found} />;
  return seen === undefined ? null : <RemovedApp title={seen} />;
}

/** What stays of the screen of an app removed while it was open: nothing to run. */
function RemovedApp({ title }: { title: string }) {
  const { t } = useTranslation();
  const { closeDialog } = useDialogs();
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && closeDialog()}>
      <DialogContent className="top-[5dvh] translate-y-0">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>{t('apps.removed')}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}

function OpenedApp({ found }: { found: AppView }) {
  const floorApps = useInjection(Apps);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const { closeDialog } = useDialogs();
  const { change } = useDock();
  const current = useCurrentFloor();
  const floorId = floorApps.floorFor(found, current?.id);
  const open = useOpenApp(floorApps.onFloor(found, floorId));
  const { app } = open;
  const floor = selectors.floorById(snapshot, floorId);
  const heading = useRef<HTMLHeadingElement>(null);
  const page = app.grants.page && app.page !== undefined;
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && closeDialog()}>
      {/*
        Hung from the top, not centred: what grows inside it, a run's result for one, moves nothing above it. It never
        scrolls, as AppScreen says, and its one column is as wide as it is, whatever an app writes.
      */}
      <DialogContent
        className={cn(
          'top-[5dvh] flex max-h-[90dvh] translate-y-0 flex-col overflow-clip sm:max-w-3xl',
          page && 'h-[90dvh]',
        )}
      >
        <DialogHeader className="min-w-0">
          <DialogTitle ref={heading} tabIndex={-1} className="wrap-anywhere">
            {app.title}
          </DialogTitle>
          {/* Short of nothing below the title: the note of a new version is laid over this box, which keeps its height. */}
          <div className="relative min-h-10">
            <DialogDescription asChild>
              <AppDescription>
                {app.description}
                {floor && (
                  <> · {t(app.global ? 'apps.globalOn' : 'apps.onFloor', { floor: floor.name })}</>
                )}
              </AppDescription>
            </DialogDescription>
            <UpdatedNote open={open} onLoaded={() => heading.current?.focus()} />
          </div>
        </DialogHeader>
        <AppScreen
          open={open}
          floorId={floorId}
          place="dialog"
          onStarted={(taskId) => {
            closeDialog();
            void navigate(`/floors/${floorId}/tasks/${taskId}`);
          }}
        >
          {floor && <WallSwitch app={app} floorId={floorId} />}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => {
                closeDialog();
                void navigate('/library?tab=apps');
              }}
            >
              {t('apps.manage')}
            </Button>
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => {
                change((now) => withApp(now, app.id));
                closeDialog();
              }}
            >
              <PanelRight />
              {t('apps.inDock')}
            </Button>
          </div>
        </AppScreen>
      </DialogContent>
    </Dialog>
  );
}
