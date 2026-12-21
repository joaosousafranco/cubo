import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';

import type { ThemeEnvironment } from './Theme';

type ResolvedTheme = 'light' | 'dark';

const ThemeContext = createContext<ThemeEnvironment | undefined>(undefined);
const ResolvedThemeContext = createContext<ResolvedTheme>('light');

/**
 * Gives the parts of the console the environment the theme is painted on, and tells them which theme, light or dark,
 * was painted last: the environment they get passes each paint of the "dark" class on to the page and notes it.
 */
export function ThemeEnvironmentProvider({
  environment,
  children,
}: {
  environment: ThemeEnvironment;
  children: ReactNode;
}) {
  const [resolved, setResolved] = useState<ResolvedTheme>('light');
  const watched = useMemo<ThemeEnvironment>(
    () => ({
      media: environment.media,
      root: {
        classList: {
          toggle: (token, force) => {
            const on = environment.root.classList.toggle(token, force);
            if (token === 'dark') setResolved(on ? 'dark' : 'light');
            return on;
          },
        },
      },
    }),
    [environment],
  );
  return (
    <ThemeContext.Provider value={watched}>
      <ResolvedThemeContext.Provider value={resolved}>{children}</ResolvedThemeContext.Provider>
    </ThemeContext.Provider>
  );
}

export function useThemeEnvironment(): ThemeEnvironment {
  const environment = useContext(ThemeContext);
  if (!environment)
    throw new Error('useThemeEnvironment needs a ThemeEnvironmentProvider above it.');
  return environment;
}

/** The theme the console shows, light or dark ("system" already resolved), as it was last painted. */
export function useResolvedTheme(): ResolvedTheme {
  return useContext(ResolvedThemeContext);
}
