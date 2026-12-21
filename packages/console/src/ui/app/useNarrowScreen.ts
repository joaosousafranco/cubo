import { useSyncExternalStore } from 'react';

/** Below the small breakpoint (640 px), where the scene keeps its phone layout. */
const NARROW = '(max-width: 639.98px)';

const query = (): MediaQueryList | undefined =>
  typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : undefined;

const subscribe = (changed: () => void) => {
  const list = query();
  list?.addEventListener('change', changed);
  return () => list?.removeEventListener('change', changed);
};

const narrow = () => query()?.matches ?? false;

/** Whether the screen is narrower than 640 px, kept up to date as it turns or is resized. */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, narrow);
}
