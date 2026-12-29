import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, anApp, aSnapshot, aStateMark } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { Dock } from './Dock';
import { type DockState, readDock } from './DockState';

const NO_PAGE = { ...anApp().grants, page: false };
const NOTES = anApp({ grants: NO_PAGE, stateMark: aStateMark('v2 ready') });
const BOARD = anApp({
  id: 'app-2',
  name: 'board',
  title: 'Board',
  description: 'The work in flight.',
  floorId: 'floor-2',
  global: true,
  grants: NO_PAGE,
  stateMark: aStateMark('on its own floor'),
  stateMarks: { 'floor-1': aStateMark('three in flight') },
});
const OTHER = anApp({ id: 'app-3', name: 'other', title: 'Other floor', floorId: 'floor-2' });

function renderApps(
  dock: Partial<DockState>,
  apps: AppView[] = [NOTES, BOARD, OTHER],
  client = new FakeOfficeClient(),
) {
  client.appStates = {
    'app-1@floor-1': 'v2 ready',
    'app-2@floor-1': 'three in flight',
    ...client.appStates,
  };
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({ open: true, pane: 'apps', width: 500, people: [], ...dock }),
  );
  return renderWithOffice(<Dock />, {
    client,
    snapshot: aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
      agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
      apps,
    }),
    route: '/floors/floor-1',
    path: '/floors/:floorId',
  });
}

const tabs = () =>
  within(screen.getByRole('tablist', { name: 'App tabs' }))
    .getAllByRole('tab')
    .map((tab) => [tab.textContent, tab.getAttribute('aria-selected'), tab.getAttribute('title')]);

describe('AppsDock', () => {
  it('says how to make an app when the floor has none, and goes to the Library', async () => {
    // Arrange
    const { user } = renderApps({}, [OTHER]);
    const said = screen.getByText(/No apps on orders-api yet/).textContent;

    // Act
    await user.click(screen.getByRole('button', { name: 'Manage in Library' }));

    // Assert
    expect({ said, url: locationSpy.current }).toEqual({
      said: 'No apps on orders-api yet. Create one in Library › Apps; a global app shows here on every floor.',
      url: '/library?tab=apps',
    });
  });

  it('has a tab for each app on the floor, the global ones marked, and shows the first', async () => {
    // Act
    renderApps({});

    // Assert
    expect({ tabs: tabs(), state: (await screen.findByText('v2 ready')).tagName }).toEqual({
      tabs: [
        ['Release notes', 'true', null],
        ['BoardGlobal', 'false', 'On every floor'],
      ],
      state: 'PRE',
    });
  });

  it('shows a global app as it is on this floor when its tab is picked, and remembers it', async () => {
    // Arrange
    const { user } = renderApps({});

    // Act
    await user.click(screen.getByRole('tab', { name: /Board/ }));

    // Assert
    expect({
      said: screen.getByText(/The work in flight/).textContent,
      state: (await screen.findByText('three in flight')).tagName,
      kept: readDock(localStorage.getItem(DOCK_KEY)).app,
    }).toEqual({
      said: 'The work in flight. · On every floor, used here on orders-api',
      state: 'PRE',
      kept: 'app-2',
    });
  });

  it('runs a command on this floor and opens the task the lead was asked to do', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.ask'] = Ok({ taskId: 'task-9' });
    const { user } = renderApps({ app: 'app-2' }, undefined, client);

    // Act
    // From the keyboard, which runs at once: the button has only just appeared.
    screen.getByRole('button', { name: 'Run' }).focus();
    await user.keyboard('{Enter}');
    await user.type(
      screen.getByRole('textbox', { name: 'What should the Software Engineer do?' }),
      'Tidy it',
    );
    await user.click(screen.getByRole('button', { name: 'Ask its lead' }));

    // Assert
    // The task opens once the office answers, which may be after the click returns.
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-1/tasks/task-9'));
    expect({ commands: client.commands, url: locationSpy.current }).toEqual({
      commands: [
        { name: 'apps.state', input: { appId: 'app-2', floorId: 'floor-1' } },
        {
          name: 'apps.run',
          input: { appId: 'app-2', command: 'refresh', floorId: 'floor-1', mark: 'person' },
        },
        { name: 'apps.ask', input: { appId: 'app-2', request: 'Tidy it', floorId: 'floor-1' } },
      ],
      url: '/floors/floor-1/tasks/task-9',
    });
  });

  it('goes to the Library from an app', async () => {
    // Arrange
    const { user } = renderApps({ app: 'gone' });
    const shown = tabs()[0]?.[1];

    // Act
    await user.click(screen.getByRole('button', { name: 'Manage in Library' }));

    // Assert
    expect({ shown, url: locationSpy.current }).toEqual({
      shown: 'true',
      url: '/library?tab=apps',
    });
  });

  it('keeps the app on screen when another comes first, and says so when it is removed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderApps({}, [NOTES], client);
    const emit = (apps: AppView[]) =>
      act(async () => client.emit({ type: 'snapshot', snapshot: aSnapshot({ apps }) }));
    const selected = () => tabs().find(([, is]) => is === 'true')?.[0];
    const first = anApp({ id: 'app-0', name: 'first', title: 'A first one', grants: NO_PAGE });
    await emit([first, NOTES]);
    const added = selected();

    // Act
    await emit([first]);
    const removed = {
      selected: selected(),
      said: screen.getByRole('alert').textContent,
      commands: screen.queryByRole('list', { name: 'Commands' }),
    };
    await user.click(screen.getByRole('tab', { name: 'A first one' }));

    // Assert
    expect({ added, removed, picked: selected() }).toEqual({
      added: 'Release notes',
      removed: { selected: undefined, said: '“Release notes” was removed.', commands: null },
      picked: 'A first one',
    });
  });

  it('says the last app on the floor was removed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderApps({}, [NOTES], client);

    // Act
    await act(async () => client.emit({ type: 'snapshot', snapshot: aSnapshot({ apps: [] }) }));

    // Assert
    expect(screen.getByRole('alert').textContent).toBe('“Release notes” was removed.');
  });

  it('shows a long description whole, and moves the focus to its tab once a new version loads', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderApps({}, [NOTES], client);
    const described = screen.getByText(/On orders-api/);
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ apps: [{ ...NOTES, description: 'Newer.' }] }),
      }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Load new version' }));

    // Assert
    expect({
      tabindex: described.getAttribute('tabindex'),
      box: described.className,
      focused: document.activeElement,
    }).toEqual({
      tabindex: '0',
      box: expect.stringMatching(/^(?!.*(line-clamp|sr-only)).*max-h-12.*overflow-y-auto/),
      focused: screen.getByRole('tab', { name: 'Release notes' }),
    });
  });
});
