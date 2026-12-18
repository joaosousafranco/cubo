import { createContext, type ReactNode, useContext } from 'react';

import type { ThemeEnvironment } from './Theme';

const ThemeContext = createContext<ThemeEnvironment | undefined>(undefined);

export function ThemeEnvironmentProvider({
  environment,
  children,
}: {
  environment: ThemeEnvironment;
  children: ReactNode;
}) {
  return <ThemeContext.Provider value={environment}>{children}</ThemeContext.Provider>;
}

export function useThemeEnvironment(): ThemeEnvironment {
  const environment = useContext(ThemeContext);
  if (!environment)
    throw new Error('useThemeEnvironment needs a ThemeEnvironmentProvider above it.');
  return environment;
}
