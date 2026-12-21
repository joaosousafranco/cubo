import { act, renderHook } from '@testing-library/react';

import { FakeThemeEnvironment } from '../../../test/FakeThemeEnvironment';
import { applyTheme } from './Theme';
import { ThemeEnvironmentProvider, useResolvedTheme, useThemeEnvironment } from './ThemeContext';

describe('useThemeEnvironment', () => {
  it('gives the environment of the provider above it, painting on its page and computer', () => {
    // Arrange
    const environment = new FakeThemeEnvironment();
    const { result } = renderHook(() => useThemeEnvironment(), {
      wrapper: ({ children }) => (
        <ThemeEnvironmentProvider environment={environment}>{children}</ThemeEnvironmentProvider>
      ),
    });

    // Act
    act(() => applyTheme('dark', result.current));

    // Assert
    expect({ painted: [...environment.classes], media: result.current.media }).toEqual({
      painted: ['dark'],
      media: environment.media,
    });
  });

  it('tells the theme last painted, light before any paint', () => {
    // Arrange
    const environment = new FakeThemeEnvironment();
    const { result } = renderHook(
      () => ({ resolved: useResolvedTheme(), env: useThemeEnvironment() }),
      {
        wrapper: ({ children }) => (
          <ThemeEnvironmentProvider environment={environment}>{children}</ThemeEnvironmentProvider>
        ),
      },
    );
    const before = result.current.resolved;

    // Act
    act(() => applyTheme('dark', result.current.env));
    const dark = result.current.resolved;
    act(() => applyTheme('light', result.current.env));

    // Assert
    expect([before, dark, result.current.resolved]).toEqual(['light', 'dark', 'light']);
  });

  it('does not take another class painted on the page for the theme', () => {
    // Arrange
    const environment = new FakeThemeEnvironment();
    const { result } = renderHook(
      () => ({ resolved: useResolvedTheme(), env: useThemeEnvironment() }),
      {
        wrapper: ({ children }) => (
          <ThemeEnvironmentProvider environment={environment}>{children}</ThemeEnvironmentProvider>
        ),
      },
    );

    // Act
    act(() => void result.current.env.root.classList.toggle('other', true));

    // Assert
    expect({ resolved: result.current.resolved, painted: [...environment.classes] }).toEqual({
      resolved: 'light',
      painted: ['other'],
    });
  });

  it('refuses to work without a provider', () => {
    // Arrange
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Act
    const rendering = () => renderHook(() => useThemeEnvironment());

    // Assert
    expect(rendering).toThrow('useThemeEnvironment needs a ThemeEnvironmentProvider above it.');
    quiet.mockRestore();
  });
});
