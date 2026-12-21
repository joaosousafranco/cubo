import { AppScreenDialog } from '../apps/AppScreenDialog';
import { WorkshopDialog } from '../workshops/WorkshopDialog';
import { AddFloorDialog } from './AddFloorDialog';
import { AgentTypeDialog, CopyAgentTypeDialog, HarnessDialog } from './CatalogDialogs';
import { CatchUpDialog } from './CatchUpDialog';
import { type DialogRequest, useDialogs } from './DialogsContext';
import {
  CloseFloorDialog,
  DepartmentDialog,
  FloorSettingsDialog,
  RemoveDepartmentDialog,
  RenameFloorDialog,
} from './FloorDialogs';
import { ManifestDialog } from './ManifestDialog';
import {
  CloseTaskDialog,
  FireDialog,
  FireLoungeDialog,
  HireDialog,
  HireDirectorDialog,
  MessageDirectorDialog,
  PersonDialog,
} from './PeopleDialogs';
import { NewTaskDialog, SettingsDialog } from './TaskDialogs';

/** The one dialog open at a time, whichever page asked for it. */
export function Dialogs() {
  const { dialog } = useDialogs();
  return dialogFor(dialog);
}

function dialogFor(dialog: DialogRequest | undefined) {
  switch (dialog?.kind) {
    case 'addFloor':
      return <AddFloorDialog />;
    case 'app':
      return <AppScreenDialog appId={dialog.appId} />;
    case 'catchUp':
      return <CatchUpDialog range={dialog.range} />;
    case 'renameFloor':
      return <RenameFloorDialog floorId={dialog.floorId} />;
    case 'floorSettings':
      return <FloorSettingsDialog floorId={dialog.floorId} />;
    case 'closeFloor':
      return <CloseFloorDialog floorId={dialog.floorId} />;
    case 'department':
      return <DepartmentDialog floorId={dialog.floorId} departmentId={dialog.departmentId} />;
    case 'removeDepartment':
      return <RemoveDepartmentDialog floorId={dialog.floorId} departmentId={dialog.departmentId} />;
    case 'hire':
      return <HireDialog floorId={dialog.floorId} departmentId={dialog.departmentId} />;
    case 'hireDirector':
      return <HireDirectorDialog floorId={dialog.floorId} />;
    case 'messageDirector':
      return <MessageDirectorDialog staffId={dialog.staffId} prompt={dialog.prompt} />;
    case 'person':
      return <PersonDialog staffId={dialog.staffId} />;
    case 'fire':
      return <FireDialog staffId={dialog.staffId} />;
    case 'closeTask':
      return <CloseTaskDialog taskId={dialog.taskId} />;
    case 'fireLounge':
      return <FireLoungeDialog floorId={dialog.floorId} />;
    case 'newTask':
      return (
        <NewTaskDialog
          floorId={dialog.floorId}
          staffId={dialog.staffId}
          prompt={dialog.prompt}
          replaces={dialog.replaces}
        />
      );
    case 'settings':
      return <SettingsDialog />;
    case 'copyAgentType':
      return (
        <CopyAgentTypeDialog agentTypeId={dialog.agentTypeId} fromFloorId={dialog.fromFloorId} />
      );
    case 'agentType':
      return <AgentTypeDialog agentTypeId={dialog.agentTypeId} />;
    case 'manifest':
      return <ManifestDialog agentTypeId={dialog.agentTypeId} />;
    case 'workshop':
      return (
        <WorkshopDialog
          kind={dialog.workshopKind}
          workshopId={dialog.workshopId}
          targetId={dialog.targetId}
        />
      );
    case 'harness':
      return <HarnessDialog harnessId={dialog.harnessId} />;
    default:
      return null;
  }
}
