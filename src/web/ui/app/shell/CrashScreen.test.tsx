import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';

import i18n from '../../i18n/i18n';
import { CrashBoundary } from './CrashScreen';

function Broken({ error }: { error: Error }): never {
  throw error;
}

describe('CrashBoundary', () => {
  beforeAll(() => i18n.changeLanguage('en'));

  it('draws the page while nothing breaks', () => {
    // Act
    render(
      <I18nextProvider i18n={i18n}>
        <CrashBoundary reload={() => undefined}>
          <p>The office</p>
        </CrashBoundary>
      </I18nextProvider>,
    );

    // Assert
    expect(screen.getByText('The office')).toBeInTheDocument();
  });

  it.each([
    [new Error('Cannot read the floor'), 'Cannot read the floor'],
    [new TypeError(''), 'TypeError'],
  ])('says what broke and reloads the page when asked', async (error, shown) => {
    // Arrange
    const reloads: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <I18nextProvider i18n={i18n}>
        <CrashBoundary reload={() => reloads.push('reload')}>
          <Broken error={error} />
        </CrashBoundary>
      </I18nextProvider>,
    );

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));

    // Assert
    expect({
      title: screen.getByRole('heading').textContent,
      what: screen.getByText(shown).tagName,
      reloads,
    }).toEqual({ title: 'Something on this page broke', what: 'PRE', reloads: ['reload'] });
  });
});
