import { PanelRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { floorFor, onFloor } from '../../domain/models/Apps';
import { floorById } from '../../domain/models/Selectors';
import { useSnapshot } from '../app/OfficeHooks';
import { useCurrentFloor } from '../app/useCurrentFloor';
import { Button } from '../components/primitives/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/primitives/dialog';
import { useDialogs } from '../dialogs/DialogsContext';
import { useDock } from '../dock/DockControl';
import { withApp } from '../dock/DockState';
import { AppScreen } from './AppScreen';
import { WallSwitch } from './WallSwitch';

/**
 * An app's screen on the floor it is used on (the floor the user is on, for a global app): its page with its live state,
 * its commands and its lead.
 */
export function AppScreenDialog({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const navigate = useNavigate();
  const { closeDialog } = useDialogs();
  const { change } = useDock();
  const current = useCurrentFloor();
  const found = snapshot.apps.find((each) => each.id === appId);
  if (!found) return null;
  const floorId = floorFor(found, current?.id);
  const app = onFloor(found, floorId);
  const floor = floorById(snapshot, floorId);
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && closeDialog()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{app.title}</DialogTitle>
          <DialogDescription>
            {app.description}
            {floor && <> · {t(app.global ? 'apps.globalOn' : 'apps.onFloor', { floor: floor.name })}</>}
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
