import { useInjection } from '@jsfsi-core/ts-react';
import { PanelRight } from 'lucide-react';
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
import { AppScreen } from './AppScreen';
import { WallSwitch } from './WallSwitch';

/**
 * An app's screen on the floor it is used on (the floor the user is on, for a global app): its page with its live state,
 * its commands and its lead.
 */
export function AppScreenDialog({ appId }: { appId: string }) {
  const floorApps = useInjection(Apps);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const { closeDialog } = useDialogs();
  const { change } = useDock();
  const current = useCurrentFloor();
  const found = snapshot.apps.find((each) => each.id === appId);
  if (!found) return null;
  const floorId = floorApps.floorFor(found, current?.id);
  const app = floorApps.onFloor(found, floorId);
  const floor = selectors.floorById(snapshot, floorId);
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && closeDialog()}>
      {/* Hung from the top, not centred: what grows inside it, a run's result for one, moves nothing above it. */}
      <DialogContent className="top-[5dvh] max-h-[90dvh] translate-y-0 overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{app.title}</DialogTitle>
          <DialogDescription>
            {app.description}
            {floor && (
              <> · {t(app.global ? 'apps.globalOn' : 'apps.onFloor', { floor: floor.name })}</>
            )}
          </DialogDescription>
        </DialogHeader>
        {floor && <WallSwitch app={app} floorId={floorId} />}
        <AppScreen
          app={app}
          floorId={floorId}
          place="dialog"
          onStarted={(taskId) => {
            closeDialog();
            void navigate(`/floors/${floorId}/tasks/${taskId}`);
          }}
        />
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
      </DialogContent>
    </Dialog>
  );
}
