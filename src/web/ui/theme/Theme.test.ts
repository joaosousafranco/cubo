import { FakeThemeEnvironment } from '../../test/FakeThemeEnvironment';
import { applyTheme, browserThemeEnvironment, followSystemTheme, storedTheme, THEME_KEY } from './Theme';

describe('Theme', () => {
  it.each([
    [undefined, 'system'],
    ['purple', 'system'],
    ['dark', 'dark'],
    ['light', 'light'],
  ])('reads a stored %s preference as %s', (stored, expected) => {
    // Arrange
    const env = new FakeThemeEnvironment();
    if (stored) env.values.set(THEME_KEY, stored);

    // Act
    const theme = storedTheme(env);

    // Assert
    expect(theme).toBe(expected);
  });

  it.each([
    ['light', false, false],
    ['light', true, false],
    ['dark', false, true],
    ['system', false, false],
    ['system', true, true],
  ] as const)('paints %s on a computer that prefers dark=%s as dark=%s', (theme, systemDark, dark) => {
    // Arrange
    const env = new FakeThemeEnvironment();
    env.systemDark = systemDark;
    env.classes.add('dark');

    // Act
    applyTheme(theme, env);

    // Assert
    expect(env.classes.has('dark')).toBe(dark);
  });

  it('follows the computer when it switches between light and dark', () => {
    // Arrange
    const env = new FakeThemeEnvironment();
    const stop = followSystemTheme('system', env);

    // Act
    env.switchSystem(true);
    const afterDark = env.classes.has('dark');
    env.switchSystem(false);
    const afterLight = env.classes.has('dark');
    stop();

    // Assert
    expect({ afterDark, afterLight, listening: env.listening }).toEqual({
      afterDark: true,
      afterLight: false,
      listening: 0,
    });
  });

  it('ignores the computer for a chosen theme', () => {
    // Arrange
    const env = new FakeThemeEnvironment();

    // Act
    const stop = followSystemTheme('light', env);
    stop();

    // Assert
    expect(env.listening).toBe(0);
  });

  it('works against the browser page', () => {
    // Arrange
    const query = { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => query),
    );

    // Act
    const env = browserThemeEnvironment();
    applyTheme('system', env);

    // Assert
    expect({ dark: document.documentElement.classList.contains('dark'), storage: env.storage }).toEqual({
      dark: true,
      storage: localStorage,
    });
    document.documentElement.classList.remove('dark');
    vi.unstubAllGlobals();
  });
});
