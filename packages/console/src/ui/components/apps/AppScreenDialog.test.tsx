import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, anApp, aSnapshot, aStateMark, NOW } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { PAGE_POLICY } from '../../../domain/models/Apps';
import i18n from '../../i18n/i18n';
import { useDialogs } from '../dialogs/DialogsContext';
import { DEFAULT_DOCK, readDock } from '../dock/DockState';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

function Open({ appId }: { appId: string }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog({ kind: 'app', appId }), [openDialog, appId]);
  return null;
}

function renderScreen(app: AppView, client = new FakeOfficeClient()) {
  const rendered = renderWithOffice(<Open appId={app.id} />, {
    client,
    route: '/floors/floor-1',
    snapshot: aSnapshot({
      agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
      apps: [app],
    }),
  });
  return { ...rendered, client };
}

const RAN = {
  command: 'refresh',
  at: NOW,
  by: 'automation' as const,
  ok: true,
  output: '3 changes',
};

describe('AppScreenDialog', () => {
  it('shows the app’s page in a sandbox with no network, and sends it the state', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<html><head></head><body>Notes</body></html>');
    client.appStates['app-1@floor-1'] = 'v2';
    renderScreen(anApp({ stateMark: aStateMark('v2'), running: ['publish'] }), client);

    // Act
    const frame = await screen.findByTitle('Release notes’s page');
    const post = vi.spyOn((frame as HTMLIFrameElement).contentWindow!, 'postMessage');
    fireEvent.load(frame);

    // Assert
    expect({
      sandbox: frame.getAttribute('sandbox'),
      policy: frame.getAttribute('srcdoc')?.includes(PAGE_POLICY),
      sent: post.mock.calls[0],
      asked: client.commands,
    }).toEqual({
      sandbox: 'allow-scripts',
      policy: true,
      sent: [
        { type: 'cubo:state', state: 'v2', running: ['publish'], language: 'en', theme: 'light' },
        '*',
      ],
      asked: [
        { name: 'apps.state', input: { appId: 'app-1', floorId: 'floor-1' } },
        { name: 'apps.page', input: { appId: 'app-1' } },
      ],
    });
  });

  it('reads the state again when the snapshot’s mark of it changes, and gives the page all of a 1 MB state', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>board</p>');
    client.appStates['app-1@floor-1'] = 'v1';
    renderScreen(anApp({ stateMark: aStateMark('v1') }), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    const large = `${'x'.repeat(1024 * 1024 - 1)}!`;
    client.appStates['app-1@floor-1'] = large;

    // Act
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({
          agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
          apps: [anApp({ stateMark: aStateMark('x', '2026-12-11T10:05:00.000Z') })],
        }),
      }),
    );

    // Assert
    expect({
      reads: client.commands.filter((command) => command.name === 'apps.state').length,
      sent: post.mock.calls.at(-1),
    }).toEqual({
      reads: 2,
      sent: [
        { type: 'cubo:state', state: large, running: [], language: 'en', theme: 'light' },
        '*',
      ],
    });
  });

  it('tells the page the console’s language and theme, again when either changes', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');

    // Act
    await act(async () => {
      document.documentElement.classList.add('dark');
      await i18n.changeLanguage('pt-PT');
    });
    const sent = post.mock.calls.at(-1);
    await act(async () => {
      document.documentElement.classList.remove('dark');
      await i18n.changeLanguage('en');
    });

    // Assert
    expect({ sent, back: post.mock.calls.at(-1) }).toEqual({
      sent: [{ type: 'cubo:state', state: null, running: [], language: 'pt', theme: 'dark' }, '*'],
      back: [{ type: 'cubo:state', state: null, running: [], language: 'en', theme: 'light' }, '*'],
    });
  });

  it('reads the state again when a run of the app ends, even when no state command printed it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>board</p>');
    client.appStates['app-1@floor-1'] = 'v1';
    const mark = aStateMark('v1');
    renderScreen(anApp({ stateMark: mark }), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    client.appStates['app-1@floor-1'] = 'v2';

    // Act
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({
          agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
          apps: [anApp({ stateMark: mark, runs: [{ ...RAN, at: '2026-12-11T10:09:00.000Z' }] })],
        }),
      }),
    );

    // Assert
    expect({
      reads: client.commands.filter((command) => command.name === 'apps.state').length,
      sent: post.mock.calls.at(-1)?.[0],
    }).toEqual({
      reads: 2,
      sent: { type: 'cubo:state', state: 'v2', running: [], language: 'en', theme: 'light' },
    });
  });

  it('runs a command the page asks for when it is switched on, and nothing for another window or one switched off', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    fireEvent.load(frame);
    const ask = (command: string, source: MessageEventSource | null) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', { data: { type: 'cubo:run', command }, source }),
        );
      });

    // Act
    await ask('refresh', frame.contentWindow);
    await ask('publish', frame.contentWindow);
    await ask('refresh', window);
    await act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { data: 'hello', source: frame.contentWindow }),
      );
    });

    // Assert
    expect(client.commands.slice(1)).toEqual([
      { name: 'apps.run', input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1' } },
    ]);
  });

  it('gives the command the input the page sent with it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    fireEvent.load(frame);

    // Act
    await act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'cubo:run', command: 'refresh', input: 'card-7; touch pwned' },
          source: frame.contentWindow,
        }),
      );
    });

    // Assert
    expect(client.commands.slice(1)).toEqual([
      {
        name: 'apps.run',
        input: {
          appId: 'app-1',
          command: 'refresh',
          floorId: 'floor-1',
          input: 'card-7; touch pwned',
        },
      },
    ]);
  });

  it('runs a command with an input of 200 characters, and tells the reader when the page gives a longer one or a control character', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    fireEvent.load(frame);
    const longest = 'x'.repeat(200);
    const ask = (input: string) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: 'cubo:run', command: 'refresh', input },
            source: frame.contentWindow,
          }),
        );
      });

    vi.mocked(toast.error).mockClear();

    // Act
    await ask(`${longest}y`);
    await ask('card\u00007');
    await ask(longest);

    // Assert
    expect(client.commands.slice(1)).toEqual([
      {
        name: 'apps.run',
        input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', input: longest },
      },
    ]);
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['“Refresh” did not run: the page gave it more than 200 characters.'],
      ['“Refresh” did not run: the page gave it control characters.'],
    ]);
  });

  it('shows what else came of a command’s last run', async () => {
    // Arrange
    // Act
    renderScreen(anApp({ runs: [{ ...RAN, note: { kind: 'started', taskId: 'task-9' } }] }));

    // Assert
    expect(await screen.findByText('Started its lead: task task-9.')).toBeInTheDocument();
  });

  it('words a note the office worded itself as it is, and in Portuguese when the console is', async () => {
    // Arrange
    await i18n.changeLanguage('pt-PT');
    const note = { kind: 'notStarted', detail: 'No one can lead it.' } as const;

    // Act
    renderScreen(anApp({ runs: [{ ...RAN, note }] }));

    // Assert
    expect(
      await screen.findByText('O seu líder não começou: No one can lead it.'),
    ).toBeInTheDocument();
    await i18n.changeLanguage('en');
  });

  it('shows no note it does not know, such as one an older office kept as text', async () => {
    // Arrange
    const old = JSON.parse('"Started its lead: task task-9."');

    // Act
    renderScreen(anApp({ runs: [{ ...RAN, note: old }] }));

    // Assert
    await screen.findByText('Publish');
    expect(screen.queryByText('Started its lead: task task-9.')).not.toBeInTheDocument();
  });

  it('says the page is opening, and drops a page that comes after the screen closed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    let answer: () => void = () => undefined;
    const command = client.command.bind(client);
    client.command = (name, input) =>
      name === 'apps.page'
        ? new Promise((resolve) => {
            answer = () => resolve(Ok('<p>late</p>'));
          })
        : command(name, input);
    const { user } = renderScreen(anApp(), client);
    const opening = (await screen.findByText('Opening the page…')).textContent;

    // Act
    await user.keyboard('{Escape}');
    await act(async () => answer());

    // Assert
    expect({ opening, dialog: screen.queryByRole('dialog') }).toEqual({
      opening: 'Opening the page…',
      dialog: null,
    });
  });

  it('drops a state that comes after the screen closed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.appStates['app-1@floor-1'] = 'late';
    client.heldCommands.add('apps.state');
    const { user } = renderScreen(
      anApp({ grants: { ...anApp().grants, page: false }, stateMark: aStateMark('late') }),
      client,
    );
    await screen.findByRole('dialog', { name: 'Release notes' });

    // Act
    await user.keyboard('{Escape}');
    await act(async () => client.releaseCommands());

    // Assert
    expect({ dialog: screen.queryByRole('dialog'), shown: screen.queryByText('late') }).toEqual({
      dialog: null,
      shown: null,
    });
  });

  it('shows the state without a page, runs a command, and how each last ran', async () => {
    // Arrange
    const app = anApp({
      grants: { ...anApp().grants, page: false },
      stateMark: aStateMark('v2: 3 changes'),
      runs: [RAN, { ...RAN, command: 'publish', by: 'you', ok: false, output: '' }],
      running: [],
    });
    const shown = new FakeOfficeClient();
    shown.appStates['app-1@floor-1'] = 'v2: 3 changes';
    const { user, client } = renderScreen(app, shown);
    const dialog = await screen.findByRole('dialog', { name: 'Release notes' });
    await within(dialog).findByText('v2: 3 changes');
    const command = (title: string) => within(dialog).getByRole('listitem', { name: title });

    // Act
    const seen = {
      floor: within(dialog).getByText(/On orders-api/).textContent,
      state: within(dialog).getByText('v2: 3 changes').textContent,
      refresh: within(command('Refresh')).getByText(/by an automation/).textContent,
      ok: Boolean(within(command('Refresh')).getByLabelText('Succeeded')),
      publish: [
        within(command('Publish')).getByText('Switched off').textContent,
        Boolean(within(command('Publish')).getByLabelText('Failed')),
        within(command('Publish')).getByText('It printed nothing.').textContent,
      ],
    };
    await user.click(within(command('Refresh')).getByRole('button', { name: 'Run' }));

    // Assert
    expect({ ...seen, sent: client.commands }).toEqual({
      floor: expect.stringContaining('On orders-api'),
      state: 'v2: 3 changes',
      refresh: expect.stringContaining(', by an automation'),
      ok: true,
      publish: ['Switched off', true, 'It printed nothing.'],
      sent: [
        { name: 'apps.state', input: { appId: 'app-1', floorId: 'floor-1' } },
        { name: 'apps.run', input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1' } },
      ],
    });
  });

  it('shows a global app made on another floor as it is on the floor the user is on, and runs it there', async () => {
    // Arrange
    const app = anApp({
      floorId: 'floor-2',
      global: true,
      grants: { ...anApp().grants, page: false },
      stateMark: aStateMark('web state'),
      stateMarks: { 'floor-1': aStateMark('orders state') },
    });
    const shown = new FakeOfficeClient();
    shown.appStates = { 'app-1@floor-2': 'web state', 'app-1@floor-1': 'orders state' };
    const { user, client } = renderScreen(app, shown);
    const dialog = await screen.findByRole('dialog', { name: 'Release notes' });
    await within(dialog).findByText('orders state');

    // Act
    const seen = {
      floor: within(dialog).getByText(/On every floor/).textContent,
      state: within(dialog).getByText('orders state').textContent,
    };
    await user.click(within(dialog).getByRole('button', { name: 'Run' }));

    // Assert
    expect({ ...seen, sent: client.commands }).toEqual({
      floor: expect.stringContaining('On every floor, used here on orders-api'),
      state: 'orders state',
      sent: [
        { name: 'apps.state', input: { appId: 'app-1', floorId: 'floor-1' } },
        { name: 'apps.run', input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1' } },
      ],
    });
  });

  it('says when it has no state and a command never ran or is running, without a lead to ask or a floor', () => {
    // Act
    renderScreen(
      anApp({
        floorId: 'gone',
        grants: { ...anApp().grants, page: false, lead: false },
        running: ['refresh'],
      }),
    );

    // Assert
    expect({
      state: screen.getByText('No state yet.').textContent,
      never: screen.getAllByText('Not run yet.').length,
      running: screen.getByRole('button', { name: 'Running…' }).hasAttribute('disabled'),
      ask: screen.queryByRole('textbox'),
      floor: screen.queryByText(/On /),
    }).toEqual({ state: 'No state yet.', never: 2, running: true, ask: null, floor: null });
  });

  it('hands a request to the app’s lead and opens the task it becomes, staying when it did not start', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderScreen(
      anApp({ grants: { ...anApp().grants, page: false }, commands: [] }),
      client,
    );
    const request = await screen.findByRole('textbox', {
      name: 'What should the Software Engineer do?',
    });
    await user.type(request, 'Write the notes');

    // Act
    // The dialog acts on the office's answer after the click returns: wait for each answer, not for the click.
    await user.click(screen.getByRole('button', { name: 'Ask its lead' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ask its lead' }).hasAttribute('disabled')).toBe(
        false,
      ),
    );
    const stayed = screen.getByRole('dialog', { name: 'Release notes' });
    client.commandResults['apps.ask'] = Ok({ taskId: 'task-9' });
    await user.click(screen.getByRole('button', { name: 'Ask its lead' }));
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-1/tasks/task-9'));

    // Assert
    expect({
      stayed: Boolean(stayed),
      sent: client.commands.map((command) => command.input),
      url: locationSpy.current,
      dialog: screen.queryByRole('dialog'),
      commands: screen.queryByRole('list', { name: 'Commands' }),
    }).toEqual({
      stayed: true,
      sent: [
        { appId: 'app-1', request: 'Write the notes', floorId: 'floor-1' },
        { appId: 'app-1', request: 'Write the notes', floorId: 'floor-1' },
      ],
      url: '/floors/floor-1/tasks/task-9',
      dialog: null,
      commands: null,
    });
  });

  it('names the lead by its id when the type is gone, goes to the Library, and shows nothing for an app gone', async () => {
    // Arrange
    const { user } = renderScreen(
      anApp({ lead: 'pilot', grants: { ...anApp().grants, page: false } }),
    );
    const asks = screen.getByRole('textbox', { name: 'What should the pilot do?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Manage in Library' }));
    const url = locationSpy.current;
    renderWithOffice(<Open appId="gone" />, { snapshot: aSnapshot() });

    // Assert
    expect({ asks: Boolean(asks), url, dialog: screen.queryByRole('dialog') }).toEqual({
      asks: true,
      url: '/library?tab=apps',
      dialog: null,
    });
  });

  it('opens the app in the side pane and closes the screen', async () => {
    // Arrange
    const { user } = renderScreen(anApp({ grants: { ...anApp().grants, page: false } }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Open in the side pane' }));

    // Assert
    expect({
      dialog: screen.queryByRole('dialog'),
      dock: readDock(localStorage.getItem(DOCK_KEY)),
    }).toEqual({
      dialog: null,
      dock: { ...DEFAULT_DOCK, open: true, pane: 'apps', app: 'app-1' },
    });
  });

  it('hangs the app on the wall of the floor it is used on, not the one it was made on', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderScreen(
      anApp({ global: true, floorId: 'floor-2', wallFloors: ['floor-2'] }),
      client,
    );
    const wall = await screen.findByRole('switch', { name: 'Show on the floor wall' });

    // Act
    await user.click(wall);

    // Assert
    expect({
      checked: wall.getAttribute('aria-checked'),
      hint:
        wall.getAttribute('aria-describedby') &&
        document.getElementById(wall.getAttribute('aria-describedby')!)?.textContent,
      sent: client.commands
        .filter((command) => command.name === 'apps.setOnWall')
        .map((command) => command.input),
    }).toEqual({
      checked: 'false',
      hint: 'A screen for this app hangs on this floor’s wall, beside the clock. Picking it opens this screen.',
      sent: [{ appId: 'app-1', floorId: 'floor-1', onWall: true }],
    });
  });

  it('switches the wall off with the reason when the wall is full, and on for an app already on it', async () => {
    // Arrange
    const full = ['a', 'b', 'c'].map((id) => anApp({ id, wallFloors: ['floor-1'] }));
    const renderOne = (appId: string) =>
      renderWithOffice(<Open appId={appId} />, {
        route: '/floors/floor-1',
        snapshot: aSnapshot({ apps: [...full, anApp({ id: 'spare' })] }),
      });

    // Act
    const spare = renderOne('spare');
    const blocked = await screen.findByRole('switch', { name: 'Show on the floor wall' });
    const blockedState = [
      blocked.hasAttribute('disabled'),
      screen.getByText(/The wall is full \(3 of 3\)/).isConnected,
    ];
    spare.unmount();
    renderOne('a');
    const hung = await screen.findByRole('switch', { name: 'Show on the floor wall' });

    // Assert
    expect({
      blockedState,
      hung: [hung.hasAttribute('disabled'), hung.getAttribute('aria-checked')],
    }).toEqual({
      blockedState: [true, true],
      hung: [false, 'true'],
    });
  });

  it('gives the reason the wall is full in formal Portuguese', async () => {
    // Arrange
    const full = ['a', 'b', 'c'].map((id) => anApp({ id, wallFloors: ['floor-1'] }));
    renderWithOffice(<Open appId="spare" />, {
      route: '/floors/floor-1',
      snapshot: aSnapshot({ apps: [...full, anApp({ id: 'spare' })] }),
    });
    await screen.findByRole('switch', { name: 'Show on the floor wall' });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const reason =
      screen.queryByText('A parede está cheia (3 de 3): tire primeiro um ecrã.') !== null;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(reason).toBe(true);
  });

  it('says when it cannot change the wall, and lets the switch be used again', async () => {
    // Arrange
    vi.mocked(toast.error).mockClear();
    const client = new FakeOfficeClient();
    const { user } = renderScreen(anApp(), client);
    const wall = await screen.findByRole('switch', { name: 'Show on the floor wall' });
    vi.spyOn(client, 'command').mockRejectedValueOnce(new Error('offline'));

    // Act
    await user.click(wall);

    // Assert
    await waitFor(() => expect(wall.hasAttribute('disabled')).toBe(false));
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Couldn't change the wall. Try again."]]);
  });
});
