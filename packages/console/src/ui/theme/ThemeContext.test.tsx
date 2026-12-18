import { renderHook } from '@testing-library/react';

import { FakeThemeEnvironment } from '../../../test/FakeThemeEnvironment';
import { ThemeEnvironmentProvider, useThemeEnvironment } from './ThemeContext';

describe('useThemeEnvironment', () => {
  it('gives the environment of the provider above it', () => {
    // Arrange
    const environment = new FakeThemeEnvironment();

    // Act
    const { result } = renderHook(() => useThemeEnvironment(), {
      wrapper: ({ children }) => (
        <ThemeEnvironmentProvider environment={environment}>{children}</ThemeEnvironmentProvider>
      ),
    });

    // Assert
    expect(result.current).toBe(environment);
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
