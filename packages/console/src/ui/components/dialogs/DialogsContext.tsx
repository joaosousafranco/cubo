import type { WorkshopKind } from '@cubo/contract/kernel/Workshops';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import type { CatchUpRange } from '../../../domain/models/CatchUp';

export type DialogRequest =
  | { readonly kind: 'addFloor' }
  | { readonly kind: 'app'; readonly appId: string }
  | { readonly kind: 'catchUp'; readonly range: CatchUpRange }
  | { readonly kind: 'renameFloor'; readonly floorId: string }
  | { readonly kind: 'floorSettings'; readonly floorId: string }
  | { readonly kind: 'closeFloor'; readonly floorId: string }
  | { readonly kind: 'department'; readonly floorId: string; readonly departmentId?: string }
  | { readonly kind: 'removeDepartment'; readonly floorId: string; readonly departmentId: string }
  | { readonly kind: 'hire'; readonly floorId: string; readonly departmentId: string }
  | { readonly kind: 'hireDirector'; readonly floorId: string }
  | { readonly kind: 'messageDirector'; readonly staffId: string; readonly prompt?: string }
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'fire'; readonly staffId: string }
  | { readonly kind: 'closeTask'; readonly taskId: string }
  | { readonly kind: 'fireLounge'; readonly floorId: string }
  | {
      readonly kind: 'newTask';
      readonly floorId: string;
      readonly staffId?: string;
      readonly prompt?: string;
      /** A failed task this one takes over: it is closed once the new task starts. */
      readonly replaces?: string;
    }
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
  openDialog(dialog: DialogRequest): void;
  closeDialog(): void;
};

const DialogsContext = createContext<Dialogs | undefined>(undefined);

export function DialogsProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogRequest | undefined>(undefined);
  const openDialog = useCallback((request: DialogRequest) => setDialog(request), []);
  const closeDialog = useCallback(() => setDialog(undefined), []);
  const value = useMemo(
    () => ({ dialog, openDialog, closeDialog }),
    [dialog, openDialog, closeDialog],
  );
  return <DialogsContext.Provider value={value}>{children}</DialogsContext.Provider>;
}

/** The dialog open now, and opening or closing one. */
export function useDialogs(): Dialogs {
  const dialogs = useContext(DialogsContext);
  if (!dialogs) throw new Error('useDialogs needs a DialogsProvider above it.');
  return dialogs;
}
