import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter } from 'react-router-dom';

import type { PairingOutcome } from '../../domain/models/PairingOutcome';
import { OfficeStore } from '../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';
import { DialogsProvider } from '../components/dialogs/DialogsContext';
import { DockProvider } from '../components/dock/DockControl';
import { restoreLanguage } from '../i18n/i18n';
import { PairThisBrowserPage } from '../pages/pairing/PairThisBrowserPage';
import { applyTheme, themeOf } from '../theme/Theme';
import { useThemeEnvironment } from '../theme/ThemeContext';
import { AppRoutes } from './AppRoutes';
import { CrashBoundary } from './shell/CrashScreen';

type AppProps = {
  /** Reloads the page, the way back from the crash screen. */
  readonly reload: () => void;
};

/**
 * The whole web app, painted in the theme and language this browser keeps before it is first shown. It first pairs with
 * the office; a browser that is not paired is told how to open Cubo, and a paired one connects. When something breaks while the page draws, the crash
 * screen says what and offers to reload.
 */
export function App({ reload }: AppProps) {
  const office = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const theme = useThemeEnvironment();
  const [outcome, setOutcome] = useState<PairingOutcome | undefined>();
  const access = outcome === 'paired';

  useLayoutEffect(() => {
    applyTheme(themeOf(preferences.kept('theme')), theme);
    restoreLanguage(preferences.kept('language'));
  }, [preferences, theme]);

  useEffect(() => {
    let current = true;
    void office.pair().then((paired) => current && setOutcome(paired));
    return () => {
      current = false;
    };
  }, [office]);

  useEffect(() => (access ? office.connect() : undefined), [office, access]);

  if (outcome === undefined) return null;
  if (outcome !== 'paired') return <PairThisBrowserPage outcome={outcome} />;
  return (
    <CrashBoundary reload={reload}>
      <BrowserRouter>
        <DialogsProvider>
          <DockProvider>
            <AppRoutes />
          </DockProvider>
        </DialogsProvider>
      </BrowserRouter>
    </CrashBoundary>
  );
}
