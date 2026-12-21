import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { TaskRoomPage } from './TaskRoomPage';

function renderRoom(tasks: readonly TaskView[], route = '/floors/floor-1/tasks/lead') {
  const client = new FakeOfficeClient();
  for (const task of tasks) client.transcripts[task.id] = [];
  return renderWithOffice(<TaskRoomPage />, {
    snapshot: aSnapshot({ staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })], tasks }),
    route,
    path: '/floors/:floorId/tasks/:taskId',
    client,
  });
}

describe('TaskRoomPage', () => {
  it('shows the whole task as a page, with a way back to Tasks', async () => {
    // Arrange
    const tasks = [aTask({ id: 'lead', title: 'Ship VAT' })];

    // Act
    renderRoom(tasks);

    // Assert
    expect({
      title: screen.getByRole('heading', { level: 1, name: 'Ship VAT' }),
      back: screen.getByRole('link', { name: 'Tasks' }).getAttribute('href'),
      maximize: screen.queryByRole('button', { name: 'Open the task room as a page' }),
    }).toEqual({
      title: expect.anything(),
      back: '/floors/floor-1/tasks?selected=lead',
      maximize: null,
    });
  });

  it('opens another task of the tree in its own room', async () => {
    // Arrange
    const tasks = [
      aTask({ id: 'lead', title: 'Ship VAT', status: 'idle' }),
      aTask({
        id: 'sub',
        parentTaskId: 'lead',
        staffId: 'staff-2',
        title: 'Test it',
        status: 'idle',
      }),
    ];
    const { user } = renderRoom(tasks);

    // Act
    await user.click(screen.getByRole('radio', { name: 'Flow' }));
    await user.click(await screen.findByRole('button', { name: /^Rui/ }));

    // Assert
    expect(locationSpy.current).toBe('/floors/floor-1/tasks/sub');
  });

  it('opens each task on its own starting tab, not on the tab left open in the last one', async () => {
    // Arrange
    const tasks = [
      aTask({ id: 'lead', title: 'Ship VAT', status: 'idle' }),
      aTask({
        id: 'sub',
        parentTaskId: 'lead',
        staffId: 'staff-2',
        title: 'Test it',
        status: 'idle',
      }),
    ];
    const { user } = renderRoom(tasks, '/floors/floor-1/tasks/sub');
    await user.click(screen.getByRole('radio', { name: 'Conversation' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the task' }));

    // Assert
    expect({
      url: locationSpy.current,
      flow: screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked'),
    }).toEqual({ url: '/floors/floor-1/tasks/lead', flow: 'true' });
  });

  it('shows what a task waiting for its person asks', () => {
    // Arrange
    const tasks = [aTask({ id: 'lead', staffId: undefined, prompt: 'Write the docs' })];

    // Act
    renderRoom(tasks);

    // Assert
    expect({
      waiting: screen.getByText('Queued · goes to Software Engineer when a slot opens'),
      prompt: screen.getByText('Write the docs'),
    }).toEqual({ waiting: expect.anything(), prompt: expect.anything() });
  });

  it('says a queued task is queued in the state word pt-PT uses, with no gendered article before the type', async () => {
    // Arrange
    renderRoom([aTask({ id: 'lead', staffId: undefined })]);

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const line = screen.getByText(/^Na fila · /).textContent;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(line).toBe('Na fila · segue para Software Engineer quando abrir um lugar');
  });

  it('names the person a queued task waits for, in English and pt-PT, as the queue on the board does', async () => {
    // Arrange
    renderRoom([aTask({ id: 'lead', staffId: 'staff-2', status: 'queued' })]);

    // Act
    const en = screen.getByText(/^Queued$/).parentElement?.textContent;
    await act(() => i18n.changeLanguage('pt-PT'));
    const pt = screen.getByText(/^Na fila$/).parentElement?.textContent;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ en, pt }).toEqual({
      en: 'Queued· for Rui, after their current work',
      pt: 'Na fila· para Rui, depois do trabalho atual',
    });
  });

  it('names the type by its id when the type is gone', () => {
    // Arrange
    const tasks = [aTask({ id: 'lead', staffId: undefined, agentTypeId: 'scribe' })];

    // Act
    renderRoom(tasks);

    // Assert
    expect(screen.getByText('Queued · goes to scribe when a slot opens')).toBeInTheDocument();
  });

  it('goes back to Tasks when the task is not there', () => {
    // Arrange
    const tasks: TaskView[] = [];

    // Act
    renderRoom(tasks, '/floors/floor-1/tasks/missing');

    // Assert
    expect(locationSpy.current).toBe('/floors/floor-1/tasks');
  });
});
