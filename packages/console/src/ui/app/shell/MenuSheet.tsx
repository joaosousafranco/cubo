import { useInjection } from '@jsfsi-core/ts-react';
import { Menu, Search, Settings } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { useChatSuggested } from '../../components/dock/ChatSuggestion';
import { useDock } from '../../components/dock/DockControl';
import { DOCK_ICONS } from '../../components/dock/DockIcons';
import { DOCK_PANES } from '../../components/dock/DockState';
import { Button } from '../../components/primitives/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../components/primitives/sheet';
import { chooseLanguage, currentLanguage, LANGUAGES } from '../../i18n/i18n';
import { THEMES, type Theme } from '../../theme/Theme';
import { useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { Elevator } from './Elevator';
import { MainNav } from './MainNav';
import { SlotsMenuItem } from './SlotsPopover';

const THEME_LABEL = {
  light: 'nav.themeLight',
  dark: 'nav.themeDark',
  system: 'nav.themeSystem',
} as const;
export const LANGUAGE_NAMES = { en: 'English', 'pt-PT': 'Português' } as const;

function Choice({
  chosen,
  onClick,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <Button
      size="sm"
      variant={chosen ? 'secondary' : 'ghost'}
      aria-pressed={chosen}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/**
 * What the bar has no room for on smaller screens: the floors and the dock's panes (below 1024px), on phones the pages,
 * the language and the theme and, below 640px, the search, the slots and the settings. It closes when the user goes to
 * another page, and when a dialog opens.
 */
export function MenuSheet({
  theme,
  chooseTheme,
  openSearch,
  triggerRef,
}: {
  theme: Theme;
  chooseTheme: (theme: Theme) => void;
  openSearch: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t, i18n } = useTranslation();
  const { openDialog, dialog } = useDialogs();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const { change } = useDock();
  const preferences = useInjection(PreferencesService);
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  // Below lg the pane covers the floor, so the menu lists its panes and points at the chat the office suggests.
  const suggested = useChatSuggested();

  useEffect(() => setOpen(false), [pathname]);
  // A dialog opened from the menu (a floor's settings, renaming it…) is the user's next step: the sheet gets out of its way.
  useEffect(() => {
    if (dialog) setOpen(false);
  }, [dialog]);

  const language = currentLanguage(i18n.language);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon"
          className="relative lg:hidden"
          aria-label={t('nav.openMenu')}
          aria-description={suggested ? t('nav.menuSuggestion') : undefined}
        >
          <Menu />
          {suggested && (
            <span
              aria-hidden
              data-testid="menu-suggestion"
              className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background"
            />
          )}
        </Button>
      </SheetTrigger>
      <SheetContent side="left" aria-describedby={undefined} className="overflow-y-auto">
        <SheetTitle className="px-5 pt-4 pb-2 font-display text-lg font-semibold">
          {t('nav.menu')}
        </SheetTitle>
        <div className="flex flex-col gap-0.5 px-3 pb-2 sm:hidden">
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => {
              setOpen(false);
              openSearch();
            }}
          >
            <Search />
            {t('palette.search')}
          </Button>
          <SlotsMenuItem />
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => {
              setOpen(false);
              openDialog({ kind: 'settings' });
            }}
          >
            <Settings />
            {t('nav.settings')}
          </Button>
        </div>
        <MainNav className="flex flex-col gap-0.5 px-3 lg:hidden" />
        {snapshot.floors.length > 0 && <Elevator className="m-3 w-auto rounded-lg" />}
        {floor && (
          <section aria-label={t('dock.title')} className="flex flex-col gap-0.5 px-3 lg:hidden">
            {DOCK_PANES.map((pane) => {
              const Icon = DOCK_ICONS[pane];
              return (
                <Button
                  key={pane}
                  variant="ghost"
                  className="justify-start"
                  aria-description={
                    pane === 'chat' && suggested ? t('dock.chat.suggested') : undefined
                  }
                  onClick={() => {
                    change((now) => ({ ...now, open: true, pane }));
                    setOpen(false);
                  }}
                >
                  <Icon />
                  {t(`dock.${pane}.title`)}
                  {pane === 'chat' && suggested && (
                    <span
                      aria-hidden
                      className="ml-auto rounded-full bg-primary px-2 py-0.5 text-[0.625rem] font-semibold text-primary-foreground"
                    >
                      {t('dock.chat.suggestedBadge')}
                    </span>
                  )}
                </Button>
              );
            })}
          </section>
        )}
        <div className="mt-auto flex flex-col gap-3 border-t p-4 lg:hidden">
          <fieldset className="flex flex-wrap items-center gap-1">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              {t('nav.language')}
            </legend>
            {LANGUAGES.map((option) => (
              <Choice
                key={option}
                chosen={language === option}
                onClick={() => {
                  preferences.keep('language', option);
                  chooseLanguage(option);
                }}
              >
                {LANGUAGE_NAMES[option]}
              </Choice>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-1">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">
              {t('nav.theme')}
            </legend>
            {THEMES.map((option) => (
              <Choice key={option} chosen={theme === option} onClick={() => chooseTheme(option)}>
                {t(THEME_LABEL[option])}
              </Choice>
            ))}
          </fieldset>
        </div>
      </SheetContent>
    </Sheet>
  );
}
