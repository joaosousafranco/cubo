import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** A person, optionally on one of their tasks; or a task that waits for its person. */
export type DrawerTarget = { readonly staffId?: string | undefined; readonly taskId?: string };

/** The drawer lives in the address, so it survives a reload and the back button closes it. */
export function useDrawer() {
  const [params, setParams] = useSearchParams();
  const staffId = params.get('person') ?? undefined;
  const taskId = params.get('task') ?? undefined;

  const open = useCallback(
    (target: DrawerTarget) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (target.staffId) next.set('person', target.staffId);
        else next.delete('person');
        if (target.taskId) next.set('task', target.taskId);
        else next.delete('task');
        return next;
      }),
    [setParams],
  );

  const close = useCallback(
    () =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('person');
        next.delete('task');
        return next;
      }),
    [setParams],
  );

  return { staffId, taskId, open, close };
}
