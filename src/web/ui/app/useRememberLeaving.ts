import { useEffect } from 'react';

import { LEFT_AT_KEY } from '../../domain/models/CatchUp';

/** Notes when you leave the office (its tab hidden or closed), for "what happened since I left?". */
export function useRememberLeaving(): void {
  useEffect(() => {
    const leave = () => localStorage.setItem(LEFT_AT_KEY, new Date().toISOString());
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
}
