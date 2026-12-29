import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';

import { AttentionProvider } from '../../components/attention/AttentionCenter';
import { Dialogs } from '../../components/dialogs/Dialogs';
import { Dock } from '../../components/dock/Dock';
import { PersonDrawer } from '../../components/drawer/PersonDrawer';
import { NoticeToasts } from '../../components/notices/NoticeToasts';
import { PairAgainBanner } from '../../components/pairing/PairAgainBanner';
import { PairAgainDialog } from '../../components/pairing/PairAgainDialog';
import { Toaster } from '../../components/primitives/sonner';
import { restoreLanguage } from '../../i18n/i18n';
import { RememberFloor } from '../LastFloor';
import { useOfficeSelector } from '../OfficeHooks';
import { useRememberLeaving } from '../useRememberLeaving';
import { AppBar } from './AppBar';
import { Elevator } from './Elevator';
import { FloorDoors, FloorDoorsProvider } from './FloorDoors';
import { InterruptedTasks } from './InterruptedTasks';
import { UpdateBar } from './UpdateBar';
import { useAttentionInTab } from './useAttentionInTab';

export function CenteredMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid h-dvh place-items-center p-8 text-center text-muted-foreground">
      {children}
    </div>
  );
}

/** The frame around every page; it waits for the first snapshot before showing the office. */
export function AppShell() {
  const { t } = useTranslation();
  // Only what the frame shows: it draws again when the office loads, goes offline, gets its first floor or new preferences.
  const loaded = useOfficeSelector((state) => state.snapshot !== undefined);
  const connection = useOfficeSelector((state) => state.connection);
  const hasFloors = useOfficeSelector((state) => (state.snapshot?.floors.length ?? 0) > 0);
  const kept = useOfficeSelector((state) => state.snapshot?.settings.preferences);
  const preferences = useInjection(PreferencesService);
  useRememberLeaving();
  useAttentionInTab();
  if (!loaded) {
    return (
      <CenteredMessage>
        <p role="status" className="flex items-center gap-2">
          {connection === 'offline' ? (
            <WifiOff className="size-4" />
          ) : (
            <LoaderCircle className="size-4 animate-spin" />
          )}
          {connection === 'offline' ? t('app.offline') : t('app.loading')}
        </p>
      </CenteredMessage>
    );
  }
  const filled = preferences.seed(kept);
  if (filled.includes('language')) restoreLanguage(preferences.kept('language'));
  return (
    <AttentionProvider>
      <FloorDoorsProvider>
        <RememberFloor />
        <div className="flex h-dvh flex-col overflow-clip bg-background text-foreground">
          <AppBar />
          {connection === 'offline' && (
            <p
              role="alert"
              className="flex items-center justify-center gap-2 bg-warning/20 py-1 text-xs"
            >
              <WifiOff className="size-3" />
              {t('app.offline')}
            </p>
          )}
          <PairAgainBanner />
          <UpdateBar />
          <div className="relative flex min-h-0 flex-1">
            {hasFloors && <Elevator collapsible className="hidden lg:flex" />}
            {/* Clipped, not hidden: an app’s page in the dock could scroll a hidden box, and its Run buttons with it. */}
            <div className="relative flex min-w-0 flex-1 overflow-clip">
              <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <Outlet />
              </main>
              {hasFloors && <Dock />}
              <FloorDoors />
            </div>
          </div>
          <PersonDrawer />
          <Dialogs />
          <PairAgainDialog />
          <InterruptedTasks />
          <NoticeToasts />
          <Toaster toastOptions={{ closeButtonAriaLabel: t('toast.dismiss') }} />
        </div>
      </FloorDoorsProvider>
    </AttentionProvider>
  );
}
