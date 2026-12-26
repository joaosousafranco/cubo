import { act, renderHook, screen, waitFor } from '@testing-library/react';

import { renderWithOffice } from '../../../test/renderWithOffice';
import { DocsPage } from '../pages/docs/DocsPage';
import { hasDocsTexts, loadDocsTexts, useDocsTexts } from './DocsTexts';
import i18n, { type Language } from './i18n';

/** The state of an app that has not opened the Docs yet: a language's dictionary without its docs text. */
function forgetDocsTexts(language: Language) {
  const bundle: Record<string, unknown> = i18n.getResourceBundle(language, 'translation');
  const rest = Object.fromEntries(Object.entries(bundle).filter(([key]) => key !== 'docs'));
  i18n.removeResourceBundle(language, 'translation');
  i18n.addResourceBundle(language, 'translation', rest);
}

afterEach(async () => {
  await Promise.all([loadDocsTexts('en'), loadDocsTexts('pt-PT')]);
});

describe('DocsTexts', () => {
  describe('Behavior', () => {
    it('adds a language’s docs text to its dictionary without touching the rest', async () => {
      // Arrange
      forgetDocsTexts('pt-PT');
      const before = hasDocsTexts('pt-PT');

      // Act
      await loadDocsTexts('pt-PT');

      // Assert
      expect({
        before,
        after: hasDocsTexts('pt-PT'),
        docs: i18n.t('docs.title', { lng: 'pt-PT' }),
        app: i18n.t('app.reload', { lng: 'pt-PT' }),
      }).toEqual({ before: false, after: true, docs: 'Documentação', app: 'Recarregar' });
    });

    it('is ready at once when the language already has its docs text', () => {
      // Act
      const { result } = renderHook(() => useDocsTexts());

      // Assert
      expect(result.current).toBe('ready');
    });

    it('is loading until the docs text arrives, then ready', async () => {
      // Arrange
      forgetDocsTexts('en');

      // Act
      const { result } = renderHook(() => useDocsTexts());
      const first = result.current;

      // Assert
      expect(first).toBe('loading');
      await waitFor(() => expect(result.current).toBe('ready'));
    });

    it('loads the other language’s docs text when the language is switched', async () => {
      // Arrange
      forgetDocsTexts('pt-PT');
      const { result } = renderHook(() => useDocsTexts());

      // Act
      await act(() => i18n.changeLanguage('pt-PT'));

      // Assert
      await waitFor(() => expect(result.current).toBe('ready'));
      expect(hasDocsTexts('pt-PT')).toBe(true);
    });

    it('stops waiting for a text when its page is gone', async () => {
      // Arrange
      forgetDocsTexts('en');
      const { result, unmount } = renderHook(() => useDocsTexts());

      // Act
      unmount();
      await loadDocsTexts('en');

      // Assert
      expect(result.current).toBe('loading');
    });
  });

  describe('Error handling', () => {
    it('is failed when the docs text cannot be loaded, and not after its page is gone', async () => {
      // Arrange
      forgetDocsTexts('en');
      const broken = vi.spyOn(i18n, 'addResourceBundle').mockImplementation(() => {
        throw new Error('chunk missing');
      });
      const gone = renderHook(() => useDocsTexts());
      gone.unmount();
      const { result } = renderHook(() => useDocsTexts());

      // Act
      await waitFor(() => expect(result.current).toBe('failed'));
      broken.mockRestore();

      // Assert
      expect(result.current).toBe('failed');
    });
  });
});

describe('DocsPage while its text loads', () => {
  it('shows the loading state, then the page', async () => {
    // Arrange
    forgetDocsTexts('en');

    // Act
    renderWithOffice(<DocsPage />, { route: '/docs', path: '/docs' });
    const loading = screen.getByRole('status').textContent;

    // Assert
    expect(loading).toBe('Opening the office…');
    expect(await screen.findByRole('heading', { name: 'Docs', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers a reload when the text cannot load', async () => {
    // Arrange
    forgetDocsTexts('en');
    const broken = vi.spyOn(i18n, 'addResourceBundle').mockImplementation(() => {
      throw new Error('chunk missing');
    });

    // Act
    renderWithOffice(<DocsPage />, { route: '/docs', path: '/docs' });
    const alert = await screen.findByRole('alert');
    broken.mockRestore();

    // Assert
    expect(alert).toHaveTextContent('Cubo was updated');
    expect(screen.getByRole('link', { name: 'Reload' })).toBeInTheDocument();
  });
});
