import { type BindingType, IoCContextProvider } from '@jsfsi-core/ts-react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';

import { CommandRefusals } from '../components/failures/CommandRefusals';
import { TooltipProvider } from '../components/primitives/tooltip';
import { CheckingRulesAnnouncer } from '../components/rules/CheckingRulesAnnouncer';
import i18n from '../i18n/i18n';
import type { ThemeEnvironment } from '../theme/Theme';
import { ThemeEnvironmentProvider } from '../theme/ThemeContext';

type AppProvidersProps = {
  readonly bindings: readonly BindingType<unknown>[];
  /** The page and computer the theme is painted on. */
  readonly theme: ThemeEnvironment;
  readonly children: ReactNode;
};

/** What every part of the console draws inside: its services, its words, its theme and its tooltips. */
export function AppProviders({ bindings, theme, children }: AppProvidersProps) {
  return (
    <IoCContextProvider bindings={bindings}>
      <I18nextProvider i18n={i18n}>
        <ThemeEnvironmentProvider environment={theme}>
          <TooltipProvider>
            <CommandRefusals />
            <CheckingRulesAnnouncer>{children}</CheckingRulesAnnouncer>
          </TooltipProvider>
        </ThemeEnvironmentProvider>
      </I18nextProvider>
    </IoCContextProvider>
  );
}
