import type { BrowserTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { FakeOfficeClient } from '../../../test/FakeOfficeClient';
import { aSnapshot } from '../../../test/fixtures';
import { eventually } from '../../../test/flush';
import { DOCK_KEY } from '../../../test/kept-keys';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { OfficeFailure } from '../../domain/models/OfficeFailure';
import { Dock } from './dock/Dock';
import { TextLink, webUrl } from './Links';

const TAB: BrowserTabView = {
  id: 'web-7',
  floorId: 'floor-1',
  number: 2,
  title: 'Docs',
  url: 'https://example.com/docs',
  openedBy: { kind: 'you' },
  createdAt: '2026-12-12T10:00:00.000Z',
};

describe('webUrl', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['  http://localhost:3000 ', 'http://localhost:3000/'],
    ['www.example.com/docs', 'https://www.example.com/docs'],
    ['mailto:ada@example.com', undefined],
    ['javascript:alert(1)', undefined],
    ['src/server/main.ts', undefined],
    [undefined, undefined],
  ])('takes %s as %s', (href, expected) => {
    // Act
    const url = webUrl(href);

    // Assert
    expect(url).toBe(expected);
  });
});

describe('TextLink', () => {
  function renderLink(
    href: string | undefined,
    client = new FakeOfficeClient(),
    snapshot = aSnapshot(),
  ) {
    return renderWithOffice(
      <>
        <TextLink href={href}>the docs</TextLink>
        <Dock />
      </>,
      { client, snapshot },
    );
  }

  it('opens a web link in a new tab of the floor browser and shows it in the dock', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['browser.open'] = Ok(TAB);
    renderLink('https://example.com/docs', client);

    // Act
    fireEvent.click(screen.getByRole('link', { name: 'the docs' }));

    // Assert
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Browser', selected: true })).toBeTruthy(),
    );
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ browserTabs: [{ ...TAB, id: 'web-1', number: 1 }, TAB] }),
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: '2. Docs' }).getAttribute('aria-selected')).toBe(
        'true',
      ),
    );
    expect([
      client.commands
        .filter((command) => command.name === 'browser.open')
        .map((command) => command.input),
      JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}').pane,
    ]).toEqual([[{ floorId: 'floor-1', url: 'https://example.com/docs' }], 'browser']);
  });

  it('opens the dock on the newest tab when the office does not say which tab it opened', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderLink('https://example.com/', client);

    // Act
    fireEvent.click(screen.getByRole('link', { name: 'the docs' }));

    // Assert
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Browser', selected: true })).toBeTruthy(),
    );
  });

  it('leaves the dock as it is when the floor browser cannot open the link', async () => {
    // Arrange
    localStorage.removeItem(DOCK_KEY);
    const client = new FakeOfficeClient();
    client.commandResults['browser.open'] = Fail(
      new OfficeFailure({ name: 'BrowserFailure', message: 'no Chrome' }),
    );
    renderLink('https://example.com/', client);

    // Act
    fireEvent.click(screen.getByRole('link', { name: 'the docs' }));

    // Assert
    await eventually(() => expect(client.commands).toHaveLength(1));
    expect(screen.queryByRole('tab', { name: 'Browser' })).toBeNull();
  });

  it('leaves a click with a modifier key to the reader’s own browser', () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderLink('https://example.com/', client);
    const link = screen.getByRole('link', { name: 'the docs' });

    // Act
    const handled = ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'].map((key) =>
      fireEvent.click(link, { [key]: true }),
    );

    // Assert
    expect([handled, client.commands]).toEqual([[true, true, true, true], []]);
  });

  it('leaves links alone where there is no floor', () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderLink('https://example.com/', client, aSnapshot({ floors: [] }));

    // Act
    const handled = fireEvent.click(screen.getByRole('link', { name: 'the docs' }));

    // Assert
    expect([handled, client.commands]).toEqual([true, []]);
  });

  it('shows what is not a web address as plain text', () => {
    // Act
    renderLink('file:///etc/passwd');

    // Assert
    expect([screen.queryByRole('link'), screen.getByText('the docs').tagName]).toEqual([
      null,
      'SPAN',
    ]);
  });
});
