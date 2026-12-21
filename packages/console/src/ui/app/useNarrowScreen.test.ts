import { act, renderHook } from '@testing-library/react';
import { useNarrowScreen } from './useNarrowScreen';

describe('useNarrowScreen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says a screen is wide where the browser cannot tell', () => {
    // Arrange
    vi.stubGlobal('matchMedia', undefined);

    // Act
    const { result } = renderHook(() => useNarrowScreen());

    // Assert
    expect(result.current).toBe(false);
  });

  it('follows the screen as it turns narrower than 640 px', () => {
    // Arrange
    const state = { matches: false };
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return state.matches;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const { result, unmount } = renderHook(() => useNarrowScreen());
    const before = result.current;

    // Act
    act(() => {
      state.matches = true;
      for (const listener of listeners) listener();
    });
    const after = result.current;
    unmount();

    // Assert
    expect({ before, after, listening: listeners.size }).toEqual({
      before: false,
      after: true,
      listening: 0,
    });
  });
});
