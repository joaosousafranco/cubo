import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TaskFiles } from './TaskFiles';
import { TaskPanel } from './TaskPanel';

function aClient() {
  const client = new FakeOfficeClient();
  client.artifacts = {
    'task-1': {
      workspaceId: 'task-1',
      files: [
        { path: 'src/app.ts', change: 'changed' },
        { path: 'notes.md', change: 'new' },
        { path: 'old.ts', change: 'deleted' },
      ],
      truncated: true,
    },
  };
  client.contents = { 'task-1:src/app.ts': { kind: 'text', text: 'export {};', size: 10 } };
  return client;
}

function renderFiles(client = aClient(), task: TaskView = aTask({ status: 'idle' })) {
  return renderWithOffice(<TaskFiles task={task} />, {
    client,
    snapshot: aSnapshot({ tasks: [task] }),
  });
}

describe('TaskFiles', () => {
  it('lists what the task made or changed, a deleted file left closed', async () => {
    // Act
    renderFiles();

    // Assert
    const list = await screen.findByRole('list', { name: 'Files the task made or changed' });
    expect({
      files: within(list)
        .getAllByRole('button')
        .map((button) => [button.textContent, button.hasAttribute('disabled')]),
      truncated: screen.getByText('Only the first 3 files are shown.'),
    }).toEqual({
      files: [
        ['app.tssrcChanged', false],
        ['notes.mdNew', false],
        ['old.tsDeleted', true],
      ],
      truncated: expect.anything(),
    });
  });

  it('opens a file in the viewer', async () => {
    // Arrange
    const { user } = renderFiles();

    // Act
    await user.click(await screen.findByRole('button', { name: /app\.ts/ }));

    // Assert
    const viewer = await screen.findByRole('region', { name: 'File viewer' });
    expect({
      text: await within(viewer).findByText('export', { exact: false }),
      current: screen.getByRole('button', { name: /app\.ts/ }).getAttribute('aria-current'),
    }).toEqual({ text: expect.anything(), current: 'true' });
  });

  it('shows a page’s source', async () => {
    // Arrange
    const client = aClient();
    client.artifacts['task-1'] = {
      workspaceId: 'task-1',
      files: [{ path: 'index.html', change: 'new' }],
      truncated: false,
    };
    client.contents['task-1:index.html'] = { kind: 'text', text: '<p>Hi</p>', size: 9 };
    const { user } = renderFiles(client);
    await user.click(await screen.findByRole('button', { name: /index\.html/ }));

    // Act
    await user.click(await screen.findByRole('radio', { name: 'Source' }));

    // Assert
    expect(await screen.findByText('Hi', { exact: false })).toBeInTheDocument();
  });

  it('opens nothing once the worktree is gone', async () => {
    // Arrange
    const client = aClient();
    client.artifacts['task-1'] = { files: [{ path: 'notes.md', change: 'new' }], truncated: false };

    // Act
    renderFiles(client);

    // Assert
    expect(await screen.findByText(/The worktree is gone/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /notes\.md/ })).toBeDisabled();
  });

  it('says when the task changed nothing, or its files cannot be listed', async () => {
    // Arrange
    const client = aClient();
    client.artifacts['task-1'] = { workspaceId: 'floor', files: [], truncated: false };
    const { unmount } = renderFiles(client);
    const none = await screen.findByText('The task has not made or changed any files yet.');
    unmount();

    // Act
    renderFiles(new FakeOfficeClient());

    // Assert
    expect({
      none: Boolean(none),
      failed: await screen.findByText('The task’s files could not be listed.'),
    }).toEqual({
      none: true,
      failed: expect.anything(),
    });
  });

  it('lists the files again on a refresh', async () => {
    // Arrange
    const client = aClient();
    const { user } = renderFiles(client);
    await screen.findByRole('list');

    // Act
    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    // Assert
    await eventually(() =>
      expect(client.fileRequests.filter((request) => request === 'files task-1')).toHaveLength(2),
    );
  });

  it('drops a list that arrives once the tab is closed', async () => {
    // Arrange
    const client = aClient();
    const { unmount } = renderFiles(client);

    // Act
    unmount();
    await Promise.resolve();

    // Assert
    expect(client.fileRequests).toEqual(['files task-1']);
  });

  it('is a tab of the task panel', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });
    const { user } = renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
      client: aClient(),
      snapshot: aSnapshot({ tasks: [task] }),
    });

    // Act
    await user.click(screen.getByRole('radio', { name: 'Files' }));

    // Assert
    expect(
      await screen.findByRole('list', { name: 'Files the task made or changed' }),
    ).toBeInTheDocument();
  });
});
