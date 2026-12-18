import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';
import { LEFT_AT } from '../../domain/models/CatchUp';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';

/** Notes when you leave the office (its tab hidden or closed), for "what happened since I left?". */
export function useRememberLeaving(): void {
  const preferences = useInjection(PreferencesService);
  useEffect(() => {
    const leave = () => preferences.remember(LEFT_AT, new Date().toISOString());
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
    };
  }, [preferences]);
}
