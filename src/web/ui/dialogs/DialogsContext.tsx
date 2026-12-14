import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import type { WorkshopKind } from '#shared/kernel/Workshops';

import type { CatchUpRange } from '../../domain/models/CatchUp';
import { useSurfaceLook } from '../components/primitives/surface-look';

export type DialogRequest =
  | { readonly kind: 'addFloor' }
  | { readonly kind: 'app'; readonly appId: string }
  | { readonly kind: 'catchUp'; readonly range: CatchUpRange }
  | { readonly kind: 'renameFloor'; readonly floorId: string }
  | { readonly kind: 'closeFloor'; readonly floorId: string }
  | { readonly kind: 'department'; readonly floorId: string; readonly departmentId?: string }
  | { readonly kind: 'removeDepartment'; readonly floorId: string; readonly departmentId: string }
  | { readonly kind: 'hire'; readonly floorId: string; readonly departmentId: string }
  | { readonly kind: 'hireDirector'; readonly floorId: string }
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'fire'; readonly staffId: string }
  | { readonly kind: 'closeTask'; readonly taskId: string }
  | { readonly kind: 'fireLounge'; readonly floorId: string }
  | { readonly kind: 'newTask'; readonly floorId: string; readonly staffId?: string; readonly prompt?: string }
  | { readonly kind: 'settings' }
  | { readonly kind: 'agentType'; readonly agentTypeId?: string }
  | { readonly kind: 'copyAgentType'; readonly agentTypeId: string; readonly fromFloorId: string }
  | { readonly kind: 'manifest'; readonly agentTypeId?: string }
  | {
      readonly kind: 'workshop';
      readonly workshopKind: WorkshopKind;
      readonly workshopId?: string;
      readonly targetId?: string;
    }
  | { readonly kind: 'harness'; readonly harnessId?: string };

type Dialogs = {
  readonly dialog: DialogRequest | undefined;
  /** The look of the view the dialog was opened from, which it takes on. */
  readonly look: string | undefined;
  openDialog(dialog: DialogRequest): void;
  closeDialog(): void;
};

type Store = Omit<Dialogs, 'openDialog'> & { open(dialog: DialogRequest, look: string | undefined): void };

const DialogsContext = createContext<Store | undefined>(undefined);

export function DialogsProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<{ dialog: DialogRequest; look: string | undefined } | undefined>(undefined);
  const open = useCallback((dialog: DialogRequest, look: string | undefined) => setOpened({ dialog, look }), []);
  const closeDialog = useCallback(() => setOpened(undefined), []);
  const value = useMemo(
    () => ({ dialog: opened?.dialog, look: opened?.look, open, closeDialog }),
    [opened, open, closeDialog],
  );
  return <DialogsContext.Provider value={value}>{children}</DialogsContext.Provider>;
}

/** The dialog open now, and opening one that takes on the look of the view it is opened from. */
export function useDialogs(): Dialogs {
  const dialogs = useContext(DialogsContext);
  if (!dialogs) throw new Error('useDialogs needs a DialogsProvider above it.');
  const look = useSurfaceLook();
  const { open } = dialogs;
  const openDialog = useCallback((dialog: DialogRequest) => open(dialog, look), [open, look]);
  return { dialog: dialogs.dialog, look: dialogs.look, openDialog, closeDialog: dialogs.closeDialog };
}
