export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

const DARK_QUERY = '(prefers-color-scheme: dark)';

export type ColorSchemeQuery = {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
};

export type ThemeEnvironment = {
  readonly root: { readonly classList: Pick<DOMTokenList, 'toggle'> };
  readonly media: (query: string) => ColorSchemeQuery;
};

export const isTheme = (value: string | null): value is Theme =>
  THEMES.some((theme) => theme === value);

/** The theme a kept preference names; "system" when none, or nothing sensible, was kept. */
export function themeOf(kept: string | null): Theme {
  return isTheme(kept) ? kept : 'system';
}

/** Paints the page in the theme; "system" follows the computer's light or dark setting. */
export function applyTheme(theme: Theme, env: ThemeEnvironment): void {
  const dark = theme === 'dark' || (theme === 'system' && env.media(DARK_QUERY).matches);
  env.root.classList.toggle('dark', dark);
}

/** Keeps a "system" theme in step when the computer switches between light and dark. */
export function followSystemTheme(theme: Theme, env: ThemeEnvironment): () => void {
  if (theme !== 'system') return () => undefined;
  const query = env.media(DARK_QUERY);
  const repaint = () => applyTheme('system', env);
  query.addEventListener('change', repaint);
  return () => query.removeEventListener('change', repaint);
}

export const browserThemeEnvironment = (): ThemeEnvironment => ({
  root: document.documentElement,
  media: (query) => window.matchMedia(query),
});
