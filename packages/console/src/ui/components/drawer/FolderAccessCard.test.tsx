import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { ACCESS_OPTIONS, type FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import { screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { PermissionCard } from './PermissionCard';

const LINUX: FolderAccessQuestion = {
  folder: '/srv/notes',
  paths: ['/srv/notes/private.txt', '/srv/notes/keys'],
  more: 3,
  system: 'linux',
  fix: `sudo chown -R "$USER" '/srv/notes/private.txt' '/srv/notes/keys'`,
};

function aRequest(access: FolderAccessQuestion): PermissionRequestView {
  return {
    id: 'folder-access-task-1-1',
    title: 'Cubo may not read 5 paths in /srv/notes',
    options: [
      { id: ACCESS_OPTIONS.retry, name: 'Try again', kind: 'allow_once' },
      { id: ACCESS_OPTIONS.leaveOut, name: 'Leave them out of the copy', kind: 'allow_once' },
      { id: ACCESS_OPTIONS.inPlace, name: 'Work in the folder directly', kind: 'allow_once' },
      { id: ACCESS_OPTIONS.cancel, name: 'Cancel', kind: 'reject_once' },
      { id: 'other', name: 'Something else', kind: 'allow_once' },
    ],
    requestedAt: NOW,
    question: true,
    access,
  };
}

function renderCard(access: FolderAccessQuestion, client = new FakeOfficeClient()) {
  return renderWithOffice(
    <PermissionCard taskId="task-1" request={aRequest(access)} personName="Ada" />,
    { client },
  );
}

describe('FolderAccessCard', () => {
  it('lists the paths Cubo may not read, how many more there are, and the fix for Linux', () => {
    // Act
    renderCard(LINUX);

    // Assert
    const card = screen.getByRole('region', {
      name: 'Ada cannot start: Cubo may not read these files',
    });
    expect({
      paths: within(card)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      fix: within(card).getByText(LINUX.fix!).tagName,
      options: within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    }).toEqual({
      paths: ['/srv/notes/private.txt', '/srv/notes/keys', 'and 3 more'],
      fix: 'PRE',
      options: [
        'Copy command',
        'Try again',
        'Leave them out of the copy',
        'Work in the folder directly',
        'Cancel',
        'Something else',
      ],
    });
    expect(card).toHaveTextContent('run this in a terminal');
  });

  it.each([
    ['mac', 'System Settings > Privacy & Security', true],
    ['windows', 'Properties > Security > Edit', false],
  ] as const)('tells the fix on %s', (system, says, command) => {
    // Act
    renderCard({
      folder: '/srv/notes',
      paths: ['/srv/notes/a'],
      more: 0,
      system,
      ...(command ? { fix: 'sudo chown -R "$USER" "/srv/notes/a"' } : {}),
    });

    // Assert
    expect({
      says: screen.getByRole('region').textContent?.includes(says),
      copy: screen.queryByRole('button', { name: 'Copy command' }) !== null,
      more: screen.queryByText(/more$/),
    }).toEqual({ says: true, copy: command, more: null });
  });

  it('asks for a folder to write in when Cubo may not make the task’s folder', () => {
    // Act
    renderCard({
      folder: '/work',
      need: 'write',
      paths: ['/work'],
      more: 0,
      system: 'linux',
      fix: `sudo mkdir -p '/work/orders-api.worktrees'`,
    });

    // Assert
    const card = screen.getByRole('region', {
      name: 'Ada cannot start: Cubo may not make the task’s folder',
    });
    expect({
      where: within(card).getByRole('list', { name: 'Where Cubo may not write' }).textContent,
      says: card.textContent?.includes('To make the folder for your account'),
    }).toEqual({ where: '/work', says: true });
  });

  it('warns that a fix for the folder the paths share changes everything in it, and offers the paths one at a time', () => {
    // Act
    renderCard({ ...LINUX, fix: `sudo chown -R "$USER" '/srv/notes'`, shared: '/srv/notes' });

    // Assert
    const warning = screen.getByRole('note', { name: 'This command changes the whole folder' });
    expect(warning).toHaveTextContent(
      'Too many files were refused to name each, so the command covers /srv/notes: it changes the owner and permissions of everything inside it, node_modules included, not only the files listed. To change less, fix the listed files one at a time instead.',
    );
  });

  it('gives no warning while the fix names each path', () => {
    // Act
    renderCard(LINUX);

    // Assert
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('copies the fix and says so', async () => {
    // Arrange
    const { user } = renderCard(LINUX);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy command' }));

    // Assert
    expect(writeText).toHaveBeenCalledWith(LINUX.fix);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('says nothing was copied when the browser refuses', async () => {
    // Arrange
    const { user } = renderCard(LINUX);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy command' }));

    // Assert
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('answers with the option the reader chose', async () => {
    // Arrange
    const { user, client } = renderCard(LINUX);

    // Act
    await user.click(screen.getByRole('button', { name: 'Leave them out of the copy' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'tasks.answer',
        input: {
          taskId: 'task-1',
          cardId: 'folder-access-task-1-1',
          optionId: ACCESS_OPTIONS.leaveOut,
        },
      },
    ]);
  });
});

describe('a double press on a folder-access card', () => {
  it('answers once, so the second press never lands on what came next', async () => {
    // Arrange
    const { user, client } = renderCard(LINUX);

    // Act
    await user.dblClick(screen.getByRole('button', { name: 'Leave them out of the copy' }));

    // Assert
    expect(client.commands).toHaveLength(1);
  });
});
