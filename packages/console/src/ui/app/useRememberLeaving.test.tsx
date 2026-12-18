import { IoCContextProvider } from '@jsfsi-core/ts-react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

import { AppBindingsOverrides } from '../../../test/app-bindings-overrides';
import { FakeOfficeClient } from '../../../test/FakeOfficeClient';
import { LEFT_AT_KEY } from '../../../test/kept-keys';
import { LocalStore } from '../../adapters/local-store/LocalStore';
import { PreferencesService } from '../../domain/services/preferences-service/PreferencesService';
import { useRememberLeaving } from './useRememberLeaving';

const preferences = new PreferencesService(new LocalStore(localStorage), new FakeOfficeClient());
const bindings = AppBindingsOverrides({
  overrides: [{ type: PreferencesService, instance: preferences }],
});

function wrapper({ children }: { children: ReactNode }) {
  return <IoCContextProvider bindings={bindings}>{children}</IoCContextProvider>;
}

const visibility = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('useRememberLeaving', () => {
  beforeEach(() => localStorage.removeItem(LEFT_AT_KEY));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('notes when the office’s tab is hidden or closed, not when it shows again', () => {
    // Arrange
    renderHook(() => useRememberLeaving(), { wrapper });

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
    const { unmount } = renderHook(() => useRememberLeaving(), { wrapper });

    // Act
    unmount();
    window.dispatchEvent(new Event('pagehide'));
    visibility('hidden');

    // Assert
    expect(localStorage.getItem(LEFT_AT_KEY)).toBeNull();
  });
});
