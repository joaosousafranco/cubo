import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { TaskBrowser } from './TaskBrowser';
import { TaskPanel } from './TaskPanel';

const FRAME = { data: 'anBn', width: 1280, height: 800 };

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

function renderBrowser(client = new FakeOfficeClient()) {
  const task = aTask();
  return renderWithOffice(<TaskBrowser task={task} />, {
    client,
    snapshot: aSnapshot({ tasks: [task] }),
  });
}

function renderPanel(task: TaskView, tools?: ('browser' | 'terminal' | 'web')[]) {
  const agentTypes = [
    anAgentType(tools ? { tools } : {}),
    anAgentType({ id: 'automation-qa', title: 'Automation QA' }),
  ];
  return renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
    client: new FakeOfficeClient(),
    snapshot: aSnapshot({ tasks: [task], agentTypes }),
  });
}

describe('TaskBrowser', () => {
  it('watches the task’s test browser at the pane’s size, saying it is watch only', () => {
    // Act
    const { client } = renderBrowser();

    // Assert
    expect({
      sent: sent(client),
      watchOnly: screen.getByText('Watch only: the agent drives this browser while it tests.')
        .textContent,
      waiting: screen.getByText(/Waiting for the test browser/).textContent,
    }).toEqual({
      sent: [['tasks.watchBrowser', { taskId: 'task-1', width: 320, height: 240 }]],
      watchOnly: expect.any(String),
      waiting: expect.any(String),
    });
  });

  it('shows the test browser’s pictures as they come', async () => {
    // Arrange
    const { client } = renderBrowser();

    // Act
    act(() => client.emit({ type: 'browser', tabId: 'task:task-1', frame: FRAME }));

    await settle();

    // Assert
    expect(screen.getByRole('img', { name: 'The task’s test browser' }).getAttribute('src')).toBe(
      'data:image/jpeg;base64,anBn',
    );
  });

  it('says which browser it shows and the address of its page', async () => {
    // Arrange
    const { client } = renderBrowser();

    // Act
    act(() => client.emit({ type: 'browser', tabId: 'task:task-1', frame: FRAME }));
    const before = screen.getByTitle('The agent’s own test browser.').textContent;
    act(() =>
      client.emit({
        type: 'browser',
        tabId: 'task:task-1',
        frame: { ...FRAME, url: 'http://localhost:5173/cart', source: 'testRun' },
      }),
    );

    await settle();

    // Assert
    expect({
      before,
      address: screen.queryAllByRole('status', { name: 'Address' }).map((line) => line.textContent),
      after: screen.getByTitle(/the project’s Playwright tests/).textContent,
    }).toEqual({ before: 'Browser', address: ['http://localhost:5173/cart'], after: 'Test run' });
  });

  it('says so when the task has no test browser now', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['tasks.watchBrowser'] = Fail(
      new OfficeFailure({ name: 'TestBrowserNotFoundFailure' }),
    );

    // Act
    renderBrowser(client);

    // Assert
    expect(await screen.findByText(/There is no test browser for this task now/)).toBeTruthy();
  });

  it('stops watching when it is no longer shown', () => {
    // Arrange
    const { client, unmount } = renderBrowser();

    // Act
    unmount();

    // Assert
    expect(sent(client)).toEqual([
      ['tasks.watchBrowser', { taskId: 'task-1', width: 320, height: 240 }],
      ['tasks.unwatchBrowser', { taskId: 'task-1' }],
    ]);
  });

  it('stops watching while the office is out of reach and watches again when it is back', async () => {
    // Arrange
    const { client } = renderBrowser();

    // Act
    act(() => client.status('offline'));
    act(() => client.status('online'));

    await settle();

    // Assert
    expect(sent(client).map(([name]) => name)).toEqual([
      'tasks.watchBrowser',
      'tasks.unwatchBrowser',
      'tasks.watchBrowser',
    ]);
  });

  it('is a tab of the task panel, with a live dot while the task works, for agents that test in a browser', async () => {
    // Arrange
    const { user } = renderPanel(aTask({ agentTypeId: 'automation-qa' }));

    // Act
    await user.click(screen.getByRole('radio', { name: /Browser/ }));

    // Assert
    expect({
      live: screen.getByLabelText('Live').tagName,
      watchOnly: screen.getByText(/Watch only/).textContent,
    }).toEqual({ live: 'SPAN', watchOnly: expect.any(String) });
  });

  it('has no live dot when the task is not working', () => {
    // Act
    renderPanel(aTask({ status: 'idle' }), ['browser']);

    // Assert
    expect({
      tab: screen.getByRole('radio', { name: /Browser/ }).textContent,
      live: screen.queryByLabelText('Live'),
    }).toEqual({ tab: 'Browser', live: null });
  });

  it('is not offered for agents that do not test in a browser', () => {
    // Act
    renderPanel(aTask(), ['terminal']);

    // Assert
    expect(screen.queryByRole('radio', { name: /Browser/ })).toBeNull();
  });
});
