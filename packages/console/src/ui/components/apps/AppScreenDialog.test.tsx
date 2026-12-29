import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentType, anApp, aSnapshot, aStateMark, NOW } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { PAGE_POLICY } from '../../../domain/models/Apps';
import i18n from '../../i18n/i18n';
import { applyTheme, type ThemeEnvironment } from '../../theme/Theme';
import { useThemeEnvironment } from '../../theme/ThemeContext';
import { useDialogs } from '../dialogs/DialogsContext';
import { DEFAULT_DOCK, readDock } from '../dock/DockState';

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), dismiss: vi.fn(), getToasts: () => [] },
}));

function Open({ appId }: { appId: string }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog({ kind: 'app', appId }), [openDialog, appId]);
  return null;
}

/** Hands the test the environment the console paints its theme on, as the parts of the console get it. */
let painted: ThemeEnvironment | undefined;
function Painter() {
  painted = useThemeEnvironment();
  return null;
}

function renderScreen(app: AppView, client = new FakeOfficeClient(), beside: ReactNode = null) {
  const rendered = renderWithOffice(
    <>
      <Open appId={app.id} />
      {beside}
    </>,
    {
      client,
      route: '/floors/floor-1',
      snapshot: aSnapshot({
        agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
        apps: [app],
      }),
    },
  );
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

  it('tells the page the console’s language, again when the user switches it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');

    // Act
    await act(async () => {
      await i18n.changeLanguage('pt-PT');
    });
    const portuguese = post.mock.calls.at(-1)?.[0];
    await act(async () => {
      await i18n.changeLanguage('en');
    });

    // Assert
    expect({ portuguese, back: post.mock.calls.at(-1)?.[0] }).toEqual({
      portuguese: { type: 'cubo:state', state: null, running: [], language: 'pt', theme: 'light' },
      back: { type: 'cubo:state', state: null, running: [], language: 'en', theme: 'light' },
    });
  });

  it('tells the page the theme, again when the console’s dark class is toggled', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client, <Painter />);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');

    // Act
    await act(async () => {
      applyTheme('dark', painted!);
    });
    await waitFor(() => expect(post.mock.calls.at(-1)?.[0]).toMatchObject({ theme: 'dark' }));
    const dark = post.mock.calls.at(-1)?.[0];
    await act(async () => {
      applyTheme('light', painted!);
    });
    await waitFor(() => expect(post.mock.calls.at(-1)?.[0]).toMatchObject({ theme: 'light' }));

    // Assert
    expect({ dark, light: post.mock.calls.at(-1)?.[0] }).toEqual({
      dark: { type: 'cubo:state', state: null, running: [], language: 'en', theme: 'dark' },
      light: { type: 'cubo:state', state: null, running: [], language: 'en', theme: 'light' },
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

    const readsAfterRun = client.commands.filter((command) => command.name === 'apps.state').length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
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
      reads: readsAfterRun,
      readsLater: client.commands.filter((command) => command.name === 'apps.state').length,
      sent: post.mock.calls.at(-1)?.[0],
    }).toEqual({
      reads: 2,
      readsLater: 2,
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

  it('never marks a run the page asks for as the person’s, whatever the page puts in its message', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.page'] = Ok('<p>hi</p>');
    renderScreen(anApp(), client);
    const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
    fireEvent.load(frame);
    const forged = { type: 'cubo:run', command: 'refresh', mark: 'person', floorId: 'floor-9' };

    // Act
    await act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { data: forged, source: frame.contentWindow }),
      );
    });

    // Assert
    expect(client.commands.slice(1)).toEqual([
      { name: 'apps.run', input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1' } },
    ]);
  });

  describe('a run the office refused', () => {
    const refused = (limit: string) => ({
      ...RAN,
      by: 'page' as const,
      ok: false,
      output: 'The office refused this, not the user.',
      refused: { kind: 'limit' as const, limit },
    });

    it('says why in the list of commands, in the user’s words and not the agents’', async () => {
      // Act
      renderScreen(anApp({ runs: [refused('No releases')] }));
      const why = await screen.findByText(
        'The limit “No releases” refused it, so nothing started.',
      );

      // Assert
      expect([why.isConnected, screen.queryByText(/not the user/)]).toEqual([true, null]);
    });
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
    const ownKey = expect.objectContaining({ id: expect.stringMatching(/^app-input:app-1:\d+$/) });
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['“Refresh” did not run: the page gave it more than 200 characters.', ownKey],
      ['“Refresh” did not run: the page gave it control characters.', ownKey],
    ]);
  });

  it('shows what else came of a command’s last run', async () => {
    // Arrange
    // Act
    renderScreen(anApp({ runs: [{ ...RAN, note: { kind: 'started', taskId: 'task-9' } }] }));

    // Assert
    expect(await screen.findByText('Started its lead: task task-9.')).toBeInTheDocument();
  });

  describe('a run’s note', () => {
    const NOTES = [
      [
        { kind: 'started', taskId: 'task-9' },
        'Started its lead: task task-9.',
        'Pôs o seu líder a trabalhar: tarefa task-9.',
      ],
      [
        { kind: 'appRemoved' },
        'The app was removed while its command ran, so its lead did not start.',
        'A app foi removida enquanto o comando corria, por isso o seu líder não começou.',
      ],
      [
        { kind: 'nothingPrinted' },
        'It printed nothing, so its lead did not start.',
        'Não escreveu nada, por isso o seu líder não começou.',
      ],
      [
        { kind: 'noLead', app: 'Board' },
        'Board has no lead, so no lead started.',
        'Board não tem líder, por isso nenhum líder começou.',
      ],
      [
        { kind: 'leadOff', app: 'Board' },
        'Board may not hand work to its lead, so its lead did not start.',
        'Board não pode passar trabalho ao seu líder, por isso o seu líder não começou.',
      ],
      [
        { kind: 'leadNotAllowed', app: 'Board', agentType: 'ghost' },
        'Its lead did not start: “ghost” is not one of the agent types Board may hand work to.',
        'O seu líder não começou: “ghost” não é um dos tipos de agente a quem Board pode passar trabalho.',
      ],
      [
        { kind: 'unknownAgentType', agentType: 'ghost' },
        'Its lead did not start: “ghost” is not an agent type of the office.',
        'O seu líder não começou: “ghost” não é um tipo de agente do escritório.',
      ],
      [
        { kind: 'agentTypesUnread' },
        'Its lead did not start: the office could not read its agent types.',
        'O seu líder não começou: o escritório não conseguiu ler os seus tipos de agente.',
      ],
      [
        { kind: 'notStarted' },
        'Its lead did not start: the office could not start its task.',
        'O seu líder não começou: o escritório não conseguiu iniciar a sua tarefa.',
      ],
      [
        { kind: 'notStarted', detail: 'No one can lead it.' },
        'Its lead did not start: No one can lead it.',
        'O seu líder não começou: No one can lead it.',
      ],
    ] as const;

    it.each(NOTES)('words %j in English and in Portuguese', async (note, english, portuguese) => {
      // Arrange
      const wording = async (language: string) => {
        await act(async () => {
          await i18n.changeLanguage(language);
        });
        const { unmount } = renderScreen(anApp({ runs: [{ ...RAN, note }] }));
        const text = (await screen.findByText('Refresh')).closest('li')?.textContent ?? '';
        unmount();
        return text;
      };

      // Act
      const en = await wording('en');
      const pt = await wording('pt-PT');
      await act(async () => {
        await i18n.changeLanguage('en');
      });

      // Assert
      expect({ en: en.includes(english), pt: pt.includes(portuguese) }).toEqual({
        en: true,
        pt: true,
      });
    });
  });

  it.each([
    ['text an older office kept', 'Started its lead: task task-9.'],
    ['a kind this console does not know', { kind: 'somethingNew' }],
    ['an empty object', {}],
    ['null', null],
  ])('shows no note it does not know: %s', async (_, old) => {
    // Arrange
    const parsed = JSON.parse(JSON.stringify(old));

    // Act
    renderScreen(anApp({ runs: [{ ...RAN, note: parsed }] }));

    // Assert
    const item = (await screen.findByText('Refresh')).closest('li');
    expect(item?.querySelector('p.text-xs')).toBeNull();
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

  it('hangs from the top of the window, so what grows inside it moves nothing above', async () => {
    // Act
    renderScreen(anApp({ grants: { ...anApp().grants, page: false } }));
    const dialog = await screen.findByRole('dialog', { name: 'Release notes' });

    // Assert
    expect(dialog.className.split(' ')).toEqual(
      expect.arrayContaining(['top-[5dvh]', 'translate-y-0']),
    );
    expect(dialog.className.split(' ')).not.toContain('-translate-y-1/2');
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
    // From the keyboard, which runs at once: the button has only just appeared.
    within(command('Refresh')).getByRole('button', { name: 'Run' }).focus();
    await user.keyboard('{Enter}');

    // Assert
    expect({ ...seen, sent: client.commands }).toEqual({
      floor: expect.stringContaining('On orders-api'),
      state: 'v2: 3 changes',
      refresh: expect.stringContaining(', by an automation'),
      ok: true,
      publish: ['Switched off', true, 'It printed nothing.'],
      sent: [
        { name: 'apps.state', input: { appId: 'app-1', floorId: 'floor-1' } },
        {
          name: 'apps.run',
          input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
        },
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
    within(dialog).getByRole('button', { name: 'Run' }).focus();
    await user.keyboard('{Enter}');

    // Assert
    expect({ ...seen, sent: client.commands }).toEqual({
      floor: expect.stringContaining('On every floor, used here on orders-api'),
      state: 'orders state',
      sent: [
        { name: 'apps.state', input: { appId: 'app-1', floorId: 'floor-1' } },
        {
          name: 'apps.run',
          input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
        },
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

  it('says over its heading, clear of every Run button, that the app was updated', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderScreen(anApp(), client);
    await settle();

    // Act
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ apps: [anApp({ description: 'Newer.' })] }),
      }),
    );
    const note = screen.getByText('This app was updated.').closest<HTMLElement>('[role="status"]')!;

    // Assert
    expect({
      said: note.textContent,
      amongRuns: note.closest('[data-app-controls]'),
      heading: note.closest('[data-slot="dialog-content"] > div')?.querySelector('h2')?.textContent,
    }).toEqual({
      said: 'This app was updated.Load new version',
      amongRuns: null,
      heading: 'Release notes',
    });
  });

  const emit = (client: FakeOfficeClient, apps: AppView[]) =>
    act(async () => client.emit({ type: 'snapshot', snapshot: aSnapshot({ apps }) }));

  it('leaves the focus ring of what scrolls room to show', async () => {
    // Act
    renderScreen(anApp());
    await settle();

    // Assert
    const scrolls = document.querySelector('[data-app-controls]')!;
    expect([
      scrolls.parentElement?.className.split(' ').includes('-mx-1'),
      scrolls.className.split(' ').includes('-mx-1'),
      scrolls.className.split(' ').includes('px-1'),
    ]).toEqual([true, false, true]);
  });

  it('shows a long description whole, in a box a mouse, a finger and a keyboard can scroll', async () => {
    // Arrange
    const long = 'Collects the merged work. '.repeat(20);

    // Act
    renderScreen(anApp({ description: long }));
    await settle();

    // Assert
    const description = screen.getByText(/Collects the merged work/);
    expect([description.getAttribute('tabindex'), description.className]).toEqual([
      '0',
      expect.stringMatching(/^(?!.*(line-clamp|sr-only)).*max-h-12.*overflow-y-auto/),
    ]);
  });

  it('keeps the app’s title in view under the note of a new version', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderScreen(anApp(), client);
    await settle();

    // Act
    await emit(client, [anApp({ description: 'Newer.' })]);

    // Assert
    const laidOver = screen
      .getByText('This app was updated.')
      .closest<HTMLElement>('[role="status"]')!.parentElement!;
    expect([laidOver.querySelector('h2'), laidOver.textContent?.includes('On orders-api')]).toEqual(
      [null, true],
    );
  });

  it('moves the focus to the title once the new version is loaded', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderScreen(anApp(), client);
    await settle();
    await emit(client, [anApp({ description: 'Newer.' })]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Load new version' }));

    // Assert
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Release notes' }));
  });

  it('says the open app was removed, in either language, with none of its Run buttons', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderScreen(anApp(), client);
    await settle();

    // Act
    await emit(client, []);
    const english = screen.getByRole('dialog', { name: 'Release notes' }).textContent;
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getByRole('dialog', { name: 'Release notes' }).textContent;

    // Assert
    expect({
      english: english?.includes('This app was removed.'),
      portuguese: portuguese?.includes('Esta app foi removida.'),
      run: screen.queryByRole('list'),
    }).toEqual({ english: true, portuguese: true, run: null });
  });

  it('names a removed app as it was last titled, and closes', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderScreen(anApp(), client);
    await settle();
    await emit(client, [anApp({ title: 'Notes' })]);
    await emit(client, []);
    const named = screen.getByRole('dialog').querySelector('h2')?.textContent;

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect({ named, dialog: screen.queryByRole('dialog') }).toEqual({
      named: 'Notes',
      dialog: null,
    });
  });
});
