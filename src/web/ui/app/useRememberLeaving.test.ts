import { renderHook } from '@testing-library/react';

import { LEFT_AT_KEY } from '../../domain/models/CatchUp';
import { useRememberLeaving } from './useRememberLeaving';

const visibility = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('useRememberLeaving', () => {
  beforeEach(() => localStorage.removeItem(LEFT_AT_KEY));
  afterEach(() => vi.restoreAllMocks());

  it('notes when the office’s tab is hidden or closed, not when it shows again', () => {
    // Arrange
    renderHook(() => useRememberLeaving());

    // Act
    visibility('visible');
    const shown = localStorage.getItem(LEFT_AT_KEY);
    visibility('hidden');
    const hidden = localStorage.getItem(LEFT_AT_KEY);
    localStorage.removeItem(LEFT_AT_KEY);
    window.dispatchEvent(new Event('pagehide'));

    // Assert
    expect({ shown, hidden, closed: localStorage.getItem(LEFT_AT_KEY) }).toEqual({
      shown: null,
      hidden: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      closed: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  it('stops noting once it is gone', () => {
    // Arrange
    const { unmount } = renderHook(() => useRememberLeaving());

    // Act
    unmount();
    window.dispatchEvent(new Event('pagehide'));
    visibility('hidden');

    // Assert
    expect(localStorage.getItem(LEFT_AT_KEY)).toBeNull();
  });
});
