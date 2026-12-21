import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { TaskBrowser } from './TaskBrowser';
import { TaskPanel } from './TaskPanel';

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

const NAME = 'task:task-1';

describe('TaskBrowser', () => {
  it('watches the task’s test browser at the pane’s size, saying it is watch only', () => {
    // Act
    const { streams } = renderBrowser();

    // Assert
    expect({
      sizes: streams.of(NAME).sizes,
      watchOnly: screen.getByText('Watch only: the agent drives this browser while it tests.')
        .textContent,
      waiting: screen.getByText(/Waiting for the test browser/).textContent,
      inputs: streams.of(NAME).inputs,
    }).toEqual({
      sizes: [[320, 240, 1]],
      watchOnly: expect.any(String),
      waiting: expect.any(String),
      inputs: [],
    });
  });

  it('draws the test browser’s pictures as they come', async () => {
    // Arrange
    const { streams, painter } = renderBrowser();
    const bytes = new Uint8Array([5, 6]);

    // Act
    act(() => streams.of(NAME).frame(bytes, 1280, 800));
    await settle();

    // Assert
    expect({
      picture: screen.getByRole('img', { name: 'The task’s test browser' }).tagName,
      painted: painter.painted.map((one) => one.bytes),
      shown: streams.of(NAME).shown,
    }).toEqual({ picture: 'CANVAS', painted: [bytes], shown: 1 });
  });

  it('says which browser it shows and the address of its page', async () => {
    // Arrange
    const { streams } = renderBrowser();

    // Act
    act(() => streams.of(NAME).frame());
    const before = screen.getByTitle('The agent’s own test browser.').textContent;
    act(() =>
      streams.of(NAME).handlers.onPage?.({ url: 'http://localhost:5173/cart', source: 'testRun' }),
    );
    act(() =>
      streams.of(NAME).handlers.onPage?.({ url: 'http://localhost:5173/cart', source: 'testRun' }),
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
    const { streams } = renderBrowser();

    // Act
    act(() => streams.of(NAME).handlers.onEnded?.());

    // Assert
    expect(await screen.findByText(/There is no test browser for this task now/)).toBeTruthy();
  });

  it('stops watching when it is no longer shown', () => {
    // Arrange
    const { streams, unmount } = renderBrowser();

    // Act
    unmount();

    // Assert
    expect(streams.of(NAME).closed).toBe(true);
  });

  it('stops watching while the office is out of reach and watches again when it is back', async () => {
    // Arrange
    const { client, streams } = renderBrowser();

    // Act
    act(() => client.status('offline'));
    act(() => client.status('online'));

    await settle();

    // Assert
    expect(streams.opened.map((stream) => [stream.tabId, stream.closed])).toEqual([
      [NAME, true],
      [NAME, false],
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
