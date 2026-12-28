import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aSnapshot, aStateMark, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { AppScreen } from './AppScreen';

/** A line as long as a command may be. */
const LINE = `npm run notes -- ${'--since=last-release '.repeat(20)}--publish`;
const RAN = { command: 'refresh', at: NOW, by: 'page' as const, ok: true, output: 'notes' };

function screenOf(app: AppView, client = new FakeOfficeClient()) {
  client.commandResults['apps.page'] = Ok('<p>board</p>');
  const rendered = renderWithOffice(
    <AppScreen app={app} floorId="floor-1" place="dialog" onStarted={() => undefined} />,
    { client, snapshot: aSnapshot({ apps: [app] }) },
  );
  return { ...rendered, client };
}

const BOTH = anApp({
  grants: { ...anApp().grants, commands: ['refresh', 'publish'] },
  commands: [
    { name: 'refresh', title: 'Refresh', run: LINE, state: true, lead: true },
    { name: 'publish', title: 'Publish', run: 'npm run publish', state: false },
  ],
});

/** Every element that takes room, in order: what is laid over the rest moves nothing, so it is left out. */
const inFlow = (root: Element) =>
  Array.from(root.querySelectorAll('*')).filter((element) => !element.closest('.absolute'));

const row = (title: string) => screen.getByRole('listitem', { name: title });

describe('AppScreen', () => {
  describe('Render', () => {
    it('shows each command line in full, wrapped, under a title and a Run button of one width', async () => {
      // Act
      screenOf(BOTH);
      await settle();

      // Assert
      const line = within(row('Refresh')).getByText(LINE);
      expect({
        line: line.className,
        button: within(row('Refresh')).getByRole('button', { name: 'Run' }).className,
      }).toEqual({
        line: expect.stringMatching(/^(?!.*truncate).*break-all.*whitespace-pre-wrap/),
        button: expect.stringContaining('w-28'),
      });
    });

    it('keeps room for a lead’s note before the command ever ran, and none for a command without a lead', async () => {
      // Act
      screenOf(BOTH);
      await settle();

      // Assert
      const room = (title: string) => row(title).querySelector('[data-note]')?.className;
      expect([room('Refresh'), room('Publish')]).toEqual([
        expect.stringContaining('h-8'),
        undefined,
      ]);
    });

    it('keeps a run’s note and output at one height, however long they are', async () => {
      // Act
      screenOf(
        anApp({
          commands: BOTH.commands,
          runs: [{ ...RAN, note: { kind: 'started', taskId: 'task-9' } }],
        }),
      );
      await settle();

      // Assert
      expect({
        note: screen.getByText('Started its lead: task task-9.').className,
        output: screen.getByText('notes').className,
      }).toEqual({
        note: expect.stringContaining('h-8 overflow-y-auto'),
        output: expect.stringContaining('h-40 overflow-auto'),
      });
    });

    it('gives the state of an app without a page one height, with or without a state yet', async () => {
      // Arrange
      const app = anApp({ grants: { ...anApp().grants, page: false } });
      const client = new FakeOfficeClient();
      client.appStates['app-1@floor-1'] = 'v2';

      // Act
      screenOf(app);
      await settle();
      const none = screen.getByText('No state yet.').className;
      screenOf({ ...app, stateMark: aStateMark('v2') }, client);
      const some = (await screen.findByText('v2')).className;

      // Assert
      expect([none, some]).toEqual([
        expect.stringContaining('h-40'),
        expect.stringContaining('h-40'),
      ]);
    });

    it('takes the page’s room while the page loads, so what follows does not move when it arrives', async () => {
      // Act
      screenOf(anApp());
      const loading = screen.getByText('Opening the page…').style.height;
      await settle();

      // Assert
      expect(loading).toBe(screen.getByTitle('Release notes’s page').style.height);
    });
  });

  describe('Behavior', () => {
    it('lets the person close the refusal, which uncovers the page and starts nothing', async () => {
      // Arrange
      const { client, user, container } = screenOf(BOTH);
      const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
      client.commandResults['apps.run'] = Ok({
        ...RAN,
        ok: false,
        refused: { kind: 'limit', limit: 'No releases' },
      });
      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: 'cubo:run', command: 'refresh' },
            source: frame.contentWindow,
          }),
        );
      });
      const before = inFlow(container);
      const sent = client.commands.length;

      // Act
      await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Close' }));

      // Assert
      expect({
        note: screen.queryByRole('alert'),
        started: client.commands.length - sent,
        unmoved: inFlow(container).every((each, at) => each === before[at]),
      }).toEqual({ note: null, started: 0, unmoved: true });
    });

    it('lays the page’s refusal over its frame: the commands keep their place as it arrives, changes and clears', async () => {
      // Arrange
      const { client, container } = screenOf(BOTH);
      const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
      const sent = vi
        .spyOn(frame.contentWindow!, 'postMessage')
        .mockImplementation(() => undefined);
      const ask = (command: string) =>
        act(async () => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'cubo:run', command },
              source: frame.contentWindow,
            }),
          );
        });
      const refused = (limit: string) =>
        Ok({ ...RAN, ok: false, output: '', refused: { kind: 'limit', limit } });
      const before = inFlow(container);
      const unmoved = () => {
        const now = inFlow(container);
        return now.length === before.length && now.every((each, at) => each === before[at]);
      };

      // Act
      client.commandResults['apps.run'] = refused('No releases');
      await ask('refresh');
      const arrived = [unmoved(), screen.getByRole('alert').textContent];
      const states = sent.mock.calls.length;
      await ask('refresh');
      const answered = sent.mock.calls.length - states;
      client.commandResults['apps.run'] = refused('No publishing');
      await ask('publish');
      const changed = [unmoved(), screen.getByRole('alert').textContent];
      client.commandResults['apps.run'] = Ok(RAN);
      await ask('publish');
      const cleared = [unmoved(), screen.queryByRole('alert')];

      // Assert: each refused ask also sends the page its state, so it never waits for an answer.
      expect({ arrived, changed, cleared, answered }).toEqual({
        arrived: [true, expect.stringContaining('No releases')],
        changed: [true, expect.stringContaining('No publishing')],
        cleared: [true, null],
        answered: 1,
      });
    });
  });
});
