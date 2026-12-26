import type { ToolStatus } from '@cubo/contract/kernel/ToolsForScripts';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { ToolsView } from './ToolsView';

const TOOLS: readonly ToolStatus[] = [
  { name: 'node', state: 'installed', version: '26.15.1' },
  { name: 'jq', state: 'installed' },
  { name: 'pandoc', state: 'missing' },
  { name: 'ffmpeg', state: 'unreadable' },
];

function renderTools(tools: readonly ToolStatus[] = TOOLS, checkedAt = '2026-12-01T12:00:00.000Z') {
  const client = new FakeOfficeClient();
  return renderWithOffice(<ToolsView />, {
    client,
    snapshot: aSnapshot({ tools: { checkedAt, tools } }),
  });
}

const rows = (name = 'Tools') =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => [item.getAttribute('aria-label'), item.textContent]);

describe('ToolsView', () => {
  it('lists what is installed with its version, what is missing and what could not be checked', () => {
    // Act
    renderTools();

    // Assert
    expect({
      hint: screen.getByText(/Tools the office knows/).textContent,
      checked: screen.getByText(/Last checked/).textContent,
      rows: rows(),
    }).toEqual({
      hint: 'Tools the office knows, and which of them this computer has. Every new task starts with this list, by name and version only: agents use what is installed and ask before installing anything.',
      checked: 'Last checked Dec 1, 2026',
      rows: [
        ['node', 'node26.15.1Installed'],
        ['jq', 'jqInstalled'],
        ['pandoc', 'pandocNot installed'],
        ['ffmpeg', 'ffmpegCould not be checked'],
      ],
    });
  });

  it('says when no check has ended yet', () => {
    // Act
    renderTools([], '');

    // Assert
    expect({
      checked: screen.getByText('Not checked yet.').textContent,
      list: screen.queryByRole('list', { name: 'Tools' }),
    }).toEqual({ checked: 'Not checked yet.', list: null });
  });

  it('checks again when asked, and waits for the answer', async () => {
    // Arrange
    const { user, client } = renderTools();
    client.heldCommands.add('tools.check');

    // Act
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    const waiting = screen.getByRole('button', { name: 'Checking…' }).hasAttribute('disabled');
    await act(async () => client.releaseCommands());

    // Assert
    expect({
      sent: client.commands.map((command) => [command.name, command.input]),
      waiting,
      again: screen.getByRole('button', { name: 'Check again' }).hasAttribute('disabled'),
    }).toEqual({ sent: [['tools.check', {}]], waiting: true, again: false });
  });

  it('shows what a new snapshot found after the check', async () => {
    // Arrange
    const { client, user } = renderTools([{ name: 'pandoc', state: 'missing' }]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({
          tools: {
            checkedAt: '2026-12-02T12:00:00.000Z',
            tools: [{ name: 'pandoc', state: 'installed', version: '3.1' }],
          },
        }),
      }),
    );

    // Assert
    expect(rows()).toEqual([['pandoc', 'pandoc3.1Installed']]);
  });

  it('says it in Portuguese', async () => {
    // Arrange
    renderTools();

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const text = {
      rows: rows('Ferramentas'),
      checked: screen.getByText(/Última verificação/).textContent,
      button: screen.getByRole('button', { name: 'Verificar de novo' }).textContent,
    };
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(text).toEqual({
      rows: [
        ['node', 'node26.15.1Instalada'],
        ['jq', 'jqInstalada'],
        ['pandoc', 'pandocNão instalada'],
        ['ffmpeg', 'ffmpegNão foi possível verificar'],
      ],
      checked: 'Última verificação 01/12/2026',
      button: 'Verificar de novo',
    });
  });
});
