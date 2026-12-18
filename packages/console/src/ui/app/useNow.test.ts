import { act, renderHook } from '@testing-library/react';

import { useNow } from './useNow';

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the time fresh while active, and still while not', () => {
    // Arrange
    const active = renderHook(() => useNow(1000));
    const idle = renderHook(() => useNow(1000, false));

    // Act
    act(() => vi.advanceTimersByTime(3000));

    // Assert
    expect([active.result.current, idle.result.current]).toEqual([
      Date.parse('2026-12-11T10:00:03.000Z'),
      Date.parse('2026-12-11T10:00:00.000Z'),
    ]);
  });

  it('stops ticking once gone', () => {
    // Arrange
    const { unmount } = renderHook(() => useNow(1000));

    // Act
    unmount();

    // Assert
    expect(vi.getTimerCount()).toBe(0);
  });
});
