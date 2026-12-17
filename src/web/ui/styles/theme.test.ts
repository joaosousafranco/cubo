import css from './global.css?raw';

/** The custom properties a theme block of global.css sets, by name. */
function themeTokens(selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...block.matchAll(/\n {2}--([a-z0-9-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
}

describe('the Indigo Ink theme in global.css', () => {
  it('sets the light and dark surface, text and brand colours of the palette', () => {
    // Arrange
    const palette = {
      background: ['#f6f7fb', '#0f1220'],
      foreground: ['#161a2b', '#e9ebf5'],
      card: ['#ffffff', '#181c2e'],
      popover: ['#ffffff', '#181c2e'],
      muted: ['#eef0f7', '#1e2338'],
      secondary: ['#eef0f7', '#1e2338'],
      'muted-foreground': ['#5b6178', '#9aa1bd'],
      border: ['#e2e5ef', '#2a3050'],
      primary: ['#4f46e5', '#8b8cff'],
      'primary-foreground': ['#ffffff', '#0f1220'],
      accent: ['#e8e7ff', '#262b52'],
      'accent-foreground': ['#2e2a8a', '#d6d8ff'],
      rail: ['#eef0f7', '#0b0d18'],
      brand: ['#4338ca', '#a5a6ff'],
    };
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const set = Object.fromEntries(Object.keys(palette).map((name) => [name, [light[name], dark[name]]]));

    // Assert
    expect(set).toEqual(palette);
  });

  it('keeps the sign, destructive and success colours as they were', () => {
    // Arrange
    const kept = {
      'sign-work': ['#0e7490', '#3ee8ff'],
      'sign-hand': ['#b45309', '#ffb547'],
      'sign-done': ['#047857', '#5dffb0'],
      'sign-failed': ['#be123c', '#ff5470'],
      'sign-quiet': ['#6d28d9', '#b9a4ff'],
      'sign-free': ['#536379', '#8ea3bd'],
      destructive: ['#c8323a', '#ff6b70'],
      success: ['#1f8a5b', '#3cc48a'],
    };
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const set = Object.fromEntries(Object.keys(kept).map((name) => [name, [light[name], dark[name]]]));

    // Assert
    expect(set).toEqual(kept);
  });

  it('gives "needs you" the raised-hand colours, with readable text on them', () => {
    // Arrange
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const warning = [light.warning, light['warning-foreground'], dark.warning, dark['warning-foreground']];

    // Assert
    expect(warning).toEqual([light['sign-hand'], '#ffffff', dark['sign-hand'], '#1b1230']);
  });
});
