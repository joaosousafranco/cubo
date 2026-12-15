import { useEffect, useState } from 'react';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { readState } from '../../domain/models/Apps';
import { useCommand } from '../app/OfficeHooks';

/**
 * The app's whole state on the floor, read with `apps.state` when the app opens and again each time the snapshot's mark
 * of it changes: the snapshot carries only the mark, so a state of any size is sent only to whoever shows it.
 */
export function useAppState(app: Pick<AppView, 'id' | 'stateMark'>, floorId: string): string | undefined {
  const run = useCommand();
  const [state, setState] = useState<string>();
  const at = app.stateMark?.at;

  useEffect(() => {
    if (at === undefined) {
      setState(undefined);
      return;
    }
    let live = true;
    void run('apps.state', { appId: app.id, floorId }).then(([answer]) => {
      if (live) setState(readState(answer));
    });
    return () => {
      live = false;
    };
  }, [run, app.id, floorId, at]);

  return state;
}
