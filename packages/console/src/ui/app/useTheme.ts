import { useInjection } from '@jsfsi-core/ts-react';
import { useCallback, useEffect, useState } from 'react';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';

import { applyTheme, followSystemTheme, type Theme, themeOf } from '../theme/Theme';
import { useThemeEnvironment } from '../theme/ThemeContext';

export type { Theme } from '../theme/Theme';

export function useTheme() {
  const env = useThemeEnvironment();
  const preferences = useInjection(PreferencesService);
  const [theme, setTheme] = useState<Theme>(() => themeOf(preferences.kept('theme')));

  useEffect(() => {
    applyTheme(theme, env);
    return followSystemTheme(theme, env);
  }, [theme, env]);

  const choose = useCallback(
    (next: Theme) => {
      preferences.keep('theme', next);
      setTheme(next);
    },
    [preferences],
  );

  return { theme, choose };
}
