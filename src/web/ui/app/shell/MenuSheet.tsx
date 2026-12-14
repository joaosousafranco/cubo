import { Menu } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { Button } from '../../components/primitives/button';
import { Sheet, SheetContent, SheetTitle } from '../../components/primitives/sheet';
import { useDock } from '../../dock/DockControl';
import { DOCK_ICONS } from '../../dock/DockIcons';
import { DOCK_PANES } from '../../dock/DockState';
import { chooseLanguage, currentLanguage, LANGUAGES } from '../../i18n/i18n';
import { THEMES, type Theme } from '../../theme/Theme';
import { useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { Elevator } from './Elevator';
import { MainNav } from './MainNav';

const THEME_LABEL = { light: 'nav.themeLight', dark: 'nav.themeDark', system: 'nav.themeSystem' } as const;
export const LANGUAGE_NAMES = { en: 'English', 'pt-PT': 'Português' } as const;

function Choice({ chosen, onClick, children }: { chosen: boolean; onClick: () => void; children: string }) {
  return (
    <Button size="sm" variant={chosen ? 'secondary' : 'ghost'} aria-pressed={chosen} onClick={onClick}>
      {children}
    </Button>
  );
}

/**
 * What the bar has no room for on smaller screens: the floors (below 1024px) and, on phones, the pages, the dock's panes,
 * the language and the theme. It closes when the user goes to another page.
 */
export function MenuSheet({ theme, chooseTheme }: { theme: Theme; chooseTheme: (theme: Theme) => void }) {
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const { change } = useDock();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  const language = currentLanguage(i18n.language);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label={t('nav.openMenu')}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu />
      </Button>
      <SheetContent side="left" aria-describedby={undefined} className="overflow-y-auto">
        <SheetTitle className="px-5 pt-4 pb-2 font-display text-lg font-semibold">{t('nav.menu')}</SheetTitle>
        <MainNav className="flex flex-col gap-0.5 px-3 lg:hidden" />
        {snapshot.floors.length > 0 && <Elevator className="m-3 w-auto rounded-lg" />}
        {floor && (
          <section aria-label={t('dock.title')} className="flex flex-col gap-0.5 px-3 md:hidden">
            {DOCK_PANES.map((pane) => {
              const Icon = DOCK_ICONS[pane];
              return (
                <Button
                  key={pane}
                  variant="ghost"
                  className="justify-start"
                  onClick={() => {
                    change((now) => ({ ...now, open: true, pane }));
                    setOpen(false);
                  }}
                >
                  <Icon />
                  {t(`dock.${pane}.title`)}
                </Button>
              );
            })}
          </section>
        )}
        <div className="mt-auto flex flex-col gap-3 border-t p-4 lg:hidden">
          <fieldset className="flex flex-wrap items-center gap-1">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">{t('nav.language')}</legend>
            {LANGUAGES.map((option) => (
              <Choice key={option} chosen={language === option} onClick={() => chooseLanguage(option)}>
                {LANGUAGE_NAMES[option]}
              </Choice>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-1">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">{t('nav.theme')}</legend>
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
