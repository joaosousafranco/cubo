import { useCallback, useEffect, useState } from 'react';

import { applyTheme, followSystemTheme, storedTheme, type Theme } from '../theme/Theme';
import { useThemeEnvironment } from '../theme/ThemeContext';
import { keepPreference } from './Preferences';

export type { Theme } from '../theme/Theme';

export function useTheme() {
  const env = useThemeEnvironment();
  const [theme, setTheme] = useState<Theme>(() => storedTheme(env));

  useEffect(() => {
    applyTheme(theme, env);
    return followSystemTheme(theme, env);
  }, [theme, env]);

  const choose = useCallback(
    (next: Theme) => {
      keepPreference('theme', next, env.storage);
      setTheme(next);
    },
    [env],
  );

  return { theme, choose };
}
