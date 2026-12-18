import { type HarnessSignInView, SIGN_IN_STATES } from '@cubo/contract/kernel/HarnessSignIn';
import { useInjection } from '@jsfsi-core/ts-react';
import { LogOut, Minus, Monitor, Moon, Plus, Sun, UserRound } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/primitives/popover';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { chooseLanguage, currentLanguage, isLanguage, LANGUAGES } from '../../i18n/i18n';
import { isTheme, THEMES, type Theme } from '../../theme/Theme';
import { useSnapshot } from '../OfficeHooks';
import { LANGUAGE_NAMES } from './MenuSheet';
import { MAX_SLOTS } from './SlotsPopover';

const THEME_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
const THEME_LABEL = {
  light: 'nav.themeLight',
  dark: 'nav.themeDark',
  system: 'nav.themeSystem',
} as const;

/** What `harnesses.signIns` answers. */
const signInViews = z.array(
  z.object({
    harnessId: z.string(),
    state: z.enum(SIGN_IN_STATES),
    accounts: z.array(
      z.object({ label: z.string(), name: z.string().optional(), active: z.boolean() }),
    ),
    canSignOut: z.boolean(),
    problem: z.string().optional(),
  }),
);

/** What `harnesses.signOut` answers. */
const signOutReport = z.object({ signedOut: z.array(z.string()), failed: z.array(z.string()) });

const canSignOut = (view: HarnessSignInView) => view.state === 'signedIn' && view.canSignOut;

/** Who a harness is signed in as, in a few words: its active account, else every account it has. */
function SignInLine({ view }: { view: HarnessSignInView }) {
  const { t } = useTranslation();
  if (view.problem) return <>{t('profile.unreachable')}</>;
  if (view.state !== 'signedIn') return <>{t(`profile.state.${view.state}`)}</>;
  const active = view.accounts.filter((account) => account.active);
  const shown = (active.length > 0 ? active : view.accounts).map((account) =>
    account.name
      ? t('profile.account', { name: account.name, label: account.label })
      : account.label,
  );
  return (
    <>
      {shown.length > 0
        ? t('profile.signedInAs', { who: shown.join(', ') })
        : t('profile.state.signedIn')}
    </>
  );
}

/** Each harness's sign-in, asked when the menu opens, with a sign-out for those that can. */
function SignIns({
  views,
  signOut,
}: {
  views: readonly HarnessSignInView[] | undefined;
  signOut: (harnessId?: string) => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  if (!views) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('profile.asking')}
      </p>
    );
  }
  if (views.length === 0)
    return <p className="text-xs text-pretty text-muted-foreground">{t('profile.none')}</p>;
  return (
    <ul aria-label={t('profile.signIns')} className="flex flex-col gap-2">
      {views.map((view) => {
        const name = selectors.harnessById(snapshot, view.harnessId)?.name ?? view.harnessId;
        return (
          <li key={view.harnessId} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{name}</span>
              <span className="text-xs text-pretty text-muted-foreground" title={view.problem}>
                <SignInLine view={view} />
              </span>
            </span>
            {canSignOut(view) && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('profile.signOutOf', { name })}
                onClick={() => signOut(view.harnessId)}
              >
                {t('profile.signOut')}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The person at the computer's menu: who each harness is signed in as, how many work at once, language and theme. */
export function ProfileMenu({
  theme,
  chooseTheme,
}: {
  theme: Theme;
  chooseTheme: (theme: Theme) => void;
}) {
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const [views, setViews] = useState<readonly HarnessSignInView[]>();
  const slots = snapshot.settings.maxWorking;

  const ask = useCallback(async () => {
    setViews(undefined);
    const [value] = await run('harnesses.signIns', {});
    const parsed = signInViews.safeParse(value);
    setViews(parsed.success ? parsed.data : []);
  }, [run]);

  const signOut = async (harnessId?: string) => {
    const [value] = await run('harnesses.signOut', harnessId ? { harnessId } : {});
    const parsed = signOutReport.safeParse(value);
    if (!parsed.success) return;
    const { signedOut, failed } = parsed.data;
    if (failed.length > 0) toast.error(t('profile.signOutFailed', { count: failed.length }));
    else toast.success(t('profile.signedOut', { count: signedOut.length }));
    await ask();
  };

  return (
    <Popover onOpenChange={(open) => open && void ask()}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('profile.open')}
          title={t('profile.open')}
        >
          <UserRound />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[20rem] flex-col p-0">
        <section aria-labelledby="profile-signed-in" className="flex flex-col gap-3 p-4">
          <h2 id="profile-signed-in" className="font-display text-base font-semibold">
            {t('profile.title')}
          </h2>
          <SignIns views={views} signOut={(harnessId) => void signOut(harnessId)} />
        </section>
        <div className="flex flex-col gap-3 border-t p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">{t('slots.count')}</span>
            <span className="flex items-center gap-1">
              <IconButton
                label={t('slots.fewer')}
                disabled={slots <= 1}
                onClick={() => void run('settings.update', { maxWorking: slots - 1 })}
              >
                <Minus aria-hidden />
              </IconButton>
              <output
                aria-label={t('slots.count')}
                className="w-8 text-center font-semibold tabular-nums"
              >
                {slots}
              </output>
              <IconButton
                label={t('slots.more')}
                disabled={slots >= MAX_SLOTS}
                onClick={() => void run('settings.update', { maxWorking: slots + 1 })}
              >
                <Plus aria-hidden />
              </IconButton>
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span id="profile-language" className="text-sm">
              {t('nav.language')}
            </span>
            <Segmented
              type="single"
              aria-labelledby="profile-language"
              value={currentLanguage(i18n.language)}
              onValueChange={(value) => {
                if (!isLanguage(value)) return;
                preferences.keep('language', value);
                chooseLanguage(value);
              }}
            >
              {LANGUAGES.map((language) => (
                <SegmentedItem key={language} value={language} lang={language}>
                  {LANGUAGE_NAMES[language]}
                </SegmentedItem>
              ))}
            </Segmented>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span id="profile-theme" className="text-sm">
              {t('nav.theme')}
            </span>
            <Segmented
              type="single"
              aria-labelledby="profile-theme"
              value={theme}
              onValueChange={(value) => {
                if (isTheme(value)) chooseTheme(value);
              }}
            >
              {THEMES.map((option) => {
                const Icon = THEME_ICON[option];
                return (
                  <SegmentedItem key={option} value={option} aria-label={t(THEME_LABEL[option])}>
                    <Icon aria-hidden />
                  </SegmentedItem>
                );
              })}
            </Segmented>
          </div>
        </div>
        <div className="border-t px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            disabled={!views?.some(canSignOut)}
            onClick={() => void signOut()}
          >
            <LogOut />
            {t('profile.signOutAll')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
