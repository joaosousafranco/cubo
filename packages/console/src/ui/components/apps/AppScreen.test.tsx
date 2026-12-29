import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aSnapshot, aStateMark, NOW } from '../../../../test/fixtures';
import { flushPromises } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { useSnapshot } from '../../app/OfficeHooks';
import { AppScreen } from './AppScreen';
import { UpdatedNote } from './UpdatedNote';
import { useOpenApp } from './useOpenApp';
import { STILL_DELAY_MS } from './useStillness';

/** A line as long as a command may be. */
const LINE = `npm run notes -- ${'--since=last-release '.repeat(20)}--publish`;
const RAN = { command: 'refresh', at: NOW, by: 'page' as const, ok: true, output: 'notes' };

/** The screen of the app as the office has it now, held as it was opened. */
function Screen({ initial }: { initial: AppView }) {
  const live = useSnapshot().apps.find((each) => each.id === initial.id) ?? initial;
  const open = useOpenApp(live);
  return (
    <>
      <UpdatedNote open={open} />
      <AppScreen open={open} floorId="floor-1" place="dialog" onStarted={() => undefined} />
    </>
  );
}

function screenOf(app: AppView, client = new FakeOfficeClient()) {
  client.commandResults['apps.page'] = Ok('<p>board</p>');
  const rendered = renderWithOffice(<Screen initial={app} />, {
    client,
    snapshot: aSnapshot({ apps: [app] }),
  });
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

    it('writes out what would not show in the name and the line of an app kept with it', async () => {
      // Act
      screenOf(
        anApp({
          commands: [
            { name: 'refresh', title: 'Publish \u202Eenod', run: 'make \u202E# x', state: false },
          ],
        }),
      );
      await settle();

      // Assert
      const kept = screen.getByRole('listitem', { name: 'Publish \\u202eenod' });
      expect([
        kept.querySelector('span')?.textContent,
        kept.querySelector('code')?.textContent,
      ]).toEqual(['Publish \\u202eenod', 'make \\u202e# x']);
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
      await user.click(
        within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss note' }),
      );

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

  describe('A Run button that moved', () => {
    const SENT = {
      name: 'apps.run',
      input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
    };
    const button = () => within(row('Refresh')).getByRole('button', { name: 'Run' });
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const click = () => fireEvent.click(button(), { detail: 1 });
    const settling = () => button().hasAttribute('data-settling');
    const runs = (client: FakeOfficeClient) =>
      client.commands.filter((command) => command.name === 'apps.run');

    /** The screen with the clock faked, and a way to put the Run button lower on screen. */
    async function placed() {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { client } = screenOf(BOTH);
      await flushPromises();
      let top = 100;
      vi.spyOn(button(), 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(10, top, 112, 32),
      );
      const move = () => {
        top += 40;
      };
      // The place it is first seen at; jsdom gave it no size before, so this is where watching its layout begins.
      await act(async () => {
        fireEvent.resize(window);
        fireEvent.scroll(window);
      });
      return { client, move };
    }

    it('ignores a click until it has been still for long enough, dimmed meanwhile', async () => {
      // Arrange
      const { client } = await placed();

      // Act
      wait(STILL_DELAY_MS - 1);
      click();
      const early = { sent: runs(client), dimmed: settling(), off: button().ariaDisabled };
      wait(1);
      click();

      // Assert
      expect({ early, dimmed: settling(), sent: runs(client) }).toEqual({
        early: { sent: [], dimmed: true, off: null },
        dimmed: false,
        sent: [SENT],
      });
    });

    it('runs from the keyboard however lately it moved', async () => {
      // Arrange
      const { client } = await placed();

      // Act
      fireEvent.click(button(), { detail: 0 });

      // Assert
      expect(runs(client)).toEqual([SENT]);
    });

    it('waits again after a scroll moves it, and not after one that leaves it', async () => {
      // Arrange
      const { client, move } = await placed();
      wait(STILL_DELAY_MS);

      // Act
      fireEvent.scroll(window);
      const left = settling();
      move();
      act(() => {
        fireEvent.scroll(window);
      });
      click();
      const moved = { dimmed: settling(), sent: runs(client) };
      wait(STILL_DELAY_MS);
      click();

      // Assert
      expect({ left, moved, sent: runs(client) }).toEqual({
        left: false,
        moved: { dimmed: true, sent: [] },
        sent: [SENT],
      });
    });

    it('ignores a click on a place it took with nothing said of it', async () => {
      // Arrange
      const { client, move } = await placed();
      wait(STILL_DELAY_MS);

      // Act
      move();
      act(() => click());

      // Assert
      expect({ sent: runs(client), dimmed: settling() }).toEqual({ sent: [], dimmed: true });
    });

    it('waits again when the layout moves it', async () => {
      // Arrange
      const watching: (() => void)[] = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(seen: (entries: object[]) => void) {
            watching.push(() => seen([{ isIntersecting: true, intersectionRatio: 0.5 }]));
          }
          observe(): void {}
          disconnect(): void {}
        },
      );
      const { move } = await placed();
      wait(STILL_DELAY_MS);

      // Act
      move();
      act(() => {
        for (const see of [...watching]) see();
      });

      // Assert
      expect(settling()).toBe(true);
    });

    const said = () =>
      screen
        .getAllByRole('status')
        .map((region) => region.textContent)
        .join('');
    const NOT_RUN =
      'Not run: the button had just appeared, moved or been uncovered. Press it again.';

    /** What is on top of the Run button: itself, or a notice laid over it, which `remove` takes away. */
    function notice() {
      const layer = document.createElement('div');
      document.body.append(layer);
      const original = document.elementFromPoint;
      document.elementFromPoint = () => (layer.isConnected ? layer : button());
      onTestFinished(() => {
        document.elementFromPoint = original;
        layer.remove();
      });
      return { layer, remove: () => act(async () => layer.remove()) };
    }

    it('says each click it leaves out, and nothing once one counts', async () => {
      // Arrange
      await placed();
      const before = said();

      // Act
      click();
      const first = screen.getByText(NOT_RUN);
      click();
      const second = screen.getByText(NOT_RUN);
      wait(STILL_DELAY_MS);
      click();

      // Assert: a new node each time, so it is read again.
      expect({ before, again: first !== second, after: said() }).toEqual({
        before: '',
        again: true,
        after: '',
      });
    });

    it('waits again once a notice over it goes away by itself', async () => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);
      const over = notice();
      await act(async () => {
        over.layer.setAttribute('data-mounted', 'true');
      });

      // Act
      await over.remove();
      const gone = settling();
      wait(STILL_DELAY_MS - 1);
      click();
      const early = runs(client);
      wait(1);
      click();

      // Assert
      expect({ gone, early, sent: runs(client) }).toEqual({ gone: true, early: [], sent: [SENT] });
    });

    it('leaves out the second click of a double click on what was over it', async () => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);
      const over = notice();

      // Act: the notice was never told of until it is pressed, and goes as it is.
      fireEvent.pointerDown(over.layer);
      over.layer.remove();
      act(() => click());

      // Assert
      expect({ sent: runs(client), said: said() }).toEqual({ sent: [], said: NOT_RUN });
    });

    // The button is at (10, 100), 112 by 32; the press is inside it, on the layer's Dismiss.
    const PRESSED = { clientX: 60, clientY: 116 };

    it.each([
      ['off to the right, still over the right corners', (x: number) => x > 100],
      ['off to the left, still over the left corners', (x: number) => x < 30],
      ['away from between the points looked at', () => false],
    ])('refuses the second press on a spot a layer slid %s', async (_, stillOver) => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);
      const over = notice();
      // It holds the same points before and after it slides, so only the pressed spot changes hands.
      document.elementFromPoint = (x) => (stillOver(x) ? over.layer : button());
      await act(async () => {
        over.layer.setAttribute('data-mounted', 'true');
      });
      wait(STILL_DELAY_MS);

      // Act
      fireEvent.pointerDown(over.layer, PRESSED);
      wait(STILL_DELAY_MS - 1);
      fireEvent.pointerDown(button(), PRESSED);
      act(() => click());

      // Assert
      expect({ sent: runs(client), said: said() }).toEqual({ sent: [], said: NOT_RUN });
    });

    it('refuses a second click on a spot whose first press was held before it let go', async () => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);
      const over = notice();
      // A layer between the points looked at, so only the pressed spot changes hands.
      document.elementFromPoint = () => button();

      // Act: the layer goes as the press lets go, long after it went down.
      fireEvent.pointerDown(over.layer, PRESSED);
      wait(STILL_DELAY_MS);
      fireEvent.click(over.layer, { ...PRESSED, detail: 1 });
      over.layer.remove();
      act(() => click());

      // Assert
      expect({ sent: runs(client), said: said() }).toEqual({ sent: [], said: NOT_RUN });
    });

    it('runs at once on a press and click of its own after its wait', async () => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);

      // Act
      fireEvent.pointerDown(button(), PRESSED);
      fireEvent.click(button(), { ...PRESSED, detail: 1 });

      // Assert
      expect(runs(client)).toEqual([SENT]);
    });

    it('does not wait again for a click the keyboard sent elsewhere, placed at the corner', async () => {
      // Arrange
      const { client } = await placed();
      // Partly out of the window, where the position such a click reports falls inside it.
      vi.mocked(button().getBoundingClientRect).mockReturnValue(new DOMRect(-10, -10, 112, 32));
      act(() => {
        fireEvent.scroll(window);
      });
      wait(STILL_DELAY_MS);

      // Act
      act(() => {
        fireEvent.click(document.body, { clientX: 0, clientY: 0, detail: 0 });
      });
      click();

      // Assert
      expect(runs(client)).toEqual([SENT]);
    });

    it.each([
      ['on the button itself', () => button(), PRESSED],
      ['left of the button', () => document.body, { clientX: 9, clientY: 116 }],
      ['right of the button', () => document.body, { clientX: 122, clientY: 116 }],
      ['above the button', () => document.body, { clientX: 60, clientY: 99 }],
      ['below the button', () => document.body, { clientX: 60, clientY: 132 }],
    ])('runs at once on a click after a press %s', async (_, target, at) => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);

      // Act
      act(() => {
        fireEvent.pointerDown(target(), at);
      });
      click();

      // Assert
      expect(runs(client)).toEqual([SENT]);
    });

    it.each(['transitionEnd', 'animationEnd'] as const)(
      'sees what came over it when %s says it arrived',
      async (event) => {
        // Arrange
        await placed();
        wait(STILL_DELAY_MS);
        const over = notice();

        // Act
        fireEvent[event](over.layer);
        over.layer.remove();
        act(() => {
          fireEvent[event](document.body);
        });

        // Assert
        expect(settling()).toBe(true);
      },
    );

    it('looks at what is over it only while it can be pressed', async () => {
      // Arrange
      const { client } = await placed();
      wait(STILL_DELAY_MS);
      (button() as HTMLButtonElement).disabled = true;
      const over = notice();

      // Act
      fireEvent.pointerDown(over.layer);
      over.layer.remove();
      (button() as HTMLButtonElement).disabled = false;
      click();

      // Assert
      expect(runs(client)).toEqual([SENT]);
    });

    it('watches only while it is in view, and waits again when it comes back', async () => {
      // Arrange
      const watching: ((inView: boolean) => void)[] = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(seen: (entries: object[]) => void, options?: object) {
            // Ours asks for no options; the layout watcher inside autoUpdate asks for a margin.
            if (!options)
              watching.push((isIntersecting) =>
                seen([{ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }]),
              );
          }
          observe(): void {}
          disconnect(): void {}
        },
      );
      const listening = vi.spyOn(window, 'addEventListener');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      screenOf(BOTH);
      await flushPromises();
      const resizes = () => listening.mock.calls.filter(([type]) => type === 'resize').length;
      const see = (inView: boolean) =>
        act(() => {
          for (const each of watching) each(inView);
        });
      const none = resizes();

      // Act
      see(true);
      const started = resizes() - none;
      see(true);
      wait(STILL_DELAY_MS);
      const shown = { more: resizes() - none - started, dimmed: settling() };
      see(false);
      const hidden = settling();
      see(true);
      const back = settling();

      // Assert
      expect({ started: started > 0, shown, hidden, back }).toEqual({
        started: true,
        shown: { more: 0, dimmed: false },
        hidden: true,
        back: true,
      });
    });

    it('stops watching when the screen closes', async () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { unmount } = screenOf(BOTH);
      await flushPromises();
      const listened = vi.spyOn(document, 'removeEventListener');
      const disconnected = vi.spyOn(MutationObserver.prototype, 'disconnect');

      // Act
      unmount();

      // Assert
      expect({
        events: listened.mock.calls.map(([type]) => type),
        watched: disconnected.mock.calls.length >= 2,
        timers: vi.getTimerCount(),
      }).toEqual({
        events: expect.arrayContaining(['pointerdown', 'transitionend', 'animationend']),
        watched: true,
        timers: 0,
      });
    });

    it('cancels a held Enter, so a command runs once at most', async () => {
      // Arrange
      screenOf(BOTH);
      await settle();

      // Act
      const first = fireEvent.keyDown(button(), { key: 'Enter' });
      const held = fireEvent.keyDown(button(), { key: 'Enter', repeat: true });
      const other = fireEvent.keyDown(button(), { key: 'Tab', repeat: true });

      // Assert: false is a keydown whose click the browser does not make.
      expect([first, held, other]).toEqual([true, false, true]);
    });
  });

  describe('Separate places', () => {
    const SCROLLS = /(^|\s|:)overflow(-[xy])?-(auto|scroll|hidden)(\s|$)/;

    it('keeps the page’s frame and the Run buttons out of any one box that can scroll', async () => {
      // Arrange
      const { container } = screenOf(BOTH);
      const frame = await screen.findByTitle('Release notes’s page');

      // Act
      const shared = screen
        .getAllByRole('button', { name: 'Run' })
        .flatMap((button) =>
          Array.from(container.querySelectorAll('*')).filter(
            (box) => box.contains(frame) && box.contains(button),
          ),
        );

      // Assert: something holds both, and none of it can be scrolled.
      expect({
        held: shared.length > 0,
        scrolling: shared.filter((box) => SCROLLS.test(box.className)),
        controls: container.querySelector('[data-app-controls]')?.contains(frame),
      }).toEqual({ held: true, scrolling: [], controls: false });
    });

    it('wraps a line with no break in the state and in a result, so nothing widens the screen', async () => {
      // Arrange
      const app = anApp({ grants: { ...anApp().grants, page: false }, runs: [RAN] });
      const client = new FakeOfficeClient();
      client.appStates['app-1@floor-1'] = 'x'.repeat(5000);

      // Act
      screenOf({ ...app, stateMark: aStateMark('x') }, client);
      const state = await screen.findByText('x'.repeat(5000));

      // Assert
      expect([state.className, screen.getByText('notes').className]).toEqual([
        expect.stringContaining('wrap-anywhere'),
        expect.stringContaining('wrap-anywhere'),
      ]);
    });
  });

  describe('A new version of the app', () => {
    const NEW = anApp({
      ...BOTH,
      grants: { ...BOTH.grants, commands: ['refresh'] },
      commands: [
        { name: 'publish', title: 'Publish', run: 'npm publish --force', state: false },
        { name: 'refresh', title: 'Refresh', run: LINE, state: true, lead: true },
      ],
    });
    const rows = () =>
      screen
        .getAllByRole('listitem')
        .map((each) => [
          each.getAttribute('aria-label'),
          within(each).queryByRole('button', { name: 'Run' })?.hasAttribute('disabled'),
        ]);
    const updated = (client: FakeOfficeClient, app: AppView) =>
      act(async () => client.emit({ type: 'snapshot', snapshot: aSnapshot({ apps: [app] }) }));

    it('keeps the rows as they were, starts no changed one, and says the app was updated', async () => {
      // Arrange
      const { client } = screenOf(BOTH);
      await settle();
      const before = rows();

      // Act
      await updated(client, NEW);

      // Assert
      expect({
        before,
        after: rows(),
        said: screen.getByText('This app was updated.').closest('[role="status"]')?.textContent,
      }).toEqual({
        before: [
          ['Refresh', false],
          ['Publish', false],
        ],
        after: [
          ['Refresh', false],
          ['Publish', true],
        ],
        said: 'This app was updated.Load new version',
      });
    });

    it('shows the new version when the person asks', async () => {
      // Arrange
      const { client, user } = screenOf(BOTH);
      await settle();
      await updated(client, NEW);

      // Act
      await user.click(screen.getByRole('button', { name: 'Load new version' }));

      // Assert
      expect({
        rows: rows(),
        line: screen.queryByText('npm publish --force') !== null,
        said: screen.queryByText('This app was updated.'),
      }).toEqual({
        rows: [
          ['Publish', undefined],
          ['Refresh', false],
        ],
        line: true,
        said: null,
      });
    });

    it('keeps the page it opened with until asked, when only the page changed', async () => {
      // Arrange
      const { client, user } = screenOf(BOTH);
      const frame = () => screen.getByTitle('Release notes’s page').getAttribute('srcdoc');
      await screen.findByTitle('Release notes’s page');
      client.commandResults['apps.page'] = Ok('<p>new board</p>');

      // Act
      await updated(client, { ...BOTH, updatedAt: '2026-12-11T11:00:00.000Z' });
      const kept = frame();
      await user.click(screen.getByRole('button', { name: 'Load new version' }));

      // Assert
      expect([kept?.includes('new board'), frame()?.includes('new board')]).toEqual([false, true]);
    });
  });

  describe('An opened result', () => {
    const runs = (client: FakeOfficeClient, list: AppView['runs']) =>
      act(async () =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ apps: [{ ...BOTH, runs: list }] }),
        }),
      );

    it('stays until the person closes it, though newer runs pushed it out', async () => {
      // Arrange
      const { client, user } = screenOf({ ...BOTH, runs: [RAN] });
      await settle();
      const summary = () => row('Refresh').querySelector('summary');
      await user.click(summary()!);
      await settle();

      // Act
      await runs(client, []);
      const pushedOut = within(row('Refresh')).queryByText('notes') !== null;
      await user.click(summary()!);
      await settle();

      // Assert
      expect({ pushedOut, closed: summary() }).toEqual({ pushedOut: true, closed: null });
    });

    it('shows the command’s newer result in its place', async () => {
      // Arrange
      const { client, user } = screenOf({ ...BOTH, runs: [RAN] });
      await settle();
      await user.click(row('Refresh').querySelector('summary')!);
      await settle();

      // Act
      await runs(client, [{ ...RAN, at: '2026-12-11T12:00:00.000Z', output: 'newer' }]);
      await runs(client, []);

      // Assert
      expect(within(row('Refresh')).queryByText('newer')).not.toBeNull();
    });
  });

  describe('Keyboard', () => {
    it('gives the focus to the page when the note is dismissed, by a button large enough to press', async () => {
      // Arrange
      const { client, user } = screenOf(BOTH);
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
      const dismiss = screen.getByRole('button', { name: 'Dismiss note' });
      const size = dismiss.className;

      // Act
      await user.click(dismiss);

      // Assert
      expect({ focused: document.activeElement, size }).toEqual({
        focused: frame,
        size: expect.stringContaining('size-6'),
      });
    });

    it('lets a keyboard reach a lead’s note, to scroll it, and passes over an empty one', async () => {
      // Act
      screenOf({ ...BOTH, runs: [{ ...RAN, note: { kind: 'started', taskId: 'task-9' } }] });
      screenOf(BOTH);
      await settle();

      // Assert
      const notes = Array.from(document.querySelectorAll('[data-note]'));
      expect(notes.map((note) => note.getAttribute('tabindex'))).toEqual(['0', null]);
    });
  });
});
