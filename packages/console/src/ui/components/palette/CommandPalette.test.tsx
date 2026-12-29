import type { PlaybookView, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { type RefObject, useState } from 'react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anApp, aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { PALETTE_KEY } from '../../../../test/kept-keys';
import {
  locationSpy,
  type RenderOptions,
  renderWithOffice,
} from '../../../../test/renderWithOffice';
import type { Theme } from '../../app/useTheme';
import i18n from '../../i18n/i18n';
import { STILL_DELAY_MS } from '../apps/useStillness';
import { CommandPalette } from './CommandPalette';

const A_RULE: RuleView = {
  id: 'rule-1',
  kind: 'limit',
  title: 'Never touch the secrets',
  text: '**/.env*',
  limitOn: 'path',
  builtIn: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const AUTOPILOT = {
  preset: 'autopilot' as const,
  planFirst: false,
  levels: PRESET_LEVELS.autopilot,
};

const SNAPSHOT = aSnapshot({
  floors: [aFloor(), aFloor({ id: 'floor-2', name: 'finance-reports', path: '/work/finance' })],
  staff: [
    aPerson(),
    aPerson({ id: 'staff-2', name: 'Rui', floorId: 'floor-2', agentTypeId: 'gone' }),
  ],
  tasks: [
    aTask(),
    aTask({
      id: 'task-2',
      title: 'Write the market brief',
      staffId: undefined,
      status: 'queued',
      floorId: 'floor-2',
    }),
    aTask({ id: 'task-3', title: 'Old VAT export', status: 'closed' }),
  ],
  rules: [
    A_RULE,
    {
      ...A_RULE,
      id: 'rule-2',
      title: 'Finance tone of voice',
      kind: 'instruction',
      floorId: 'floor-2',
    },
  ],
});

const PLAYBOOK: PlaybookView = {
  id: 'bug-fix',
  title: 'Bug fix',
  description: 'Finds and fixes a bug.',
  floors: 'any',
  sendBack: 2,
  steps: [
    { title: 'Reproduce', who: { kind: 'you' }, instructions: '' },
    { title: 'Fix', who: { kind: 'you' }, instructions: '' },
  ],
  text: '---\nname: bug-fix\n---\n',
  builtIn: true,
  record: { runs: 0, done: 0, untouched: 0 },
};

const REPEAT = { instruction: 'Tidy up', everySeconds: 3600, paused: false, runs: 2 };

/** A floor with a playbook, an automation ready to run now, and a paused one mid-round. */
const LOOPS = aSnapshot({
  floors: [aFloor()],
  staff: [],
  playbooks: [PLAYBOOK],
  tasks: [
    aTask({ id: 'auto-1', title: 'Nightly tidy', status: 'idle', repeat: REPEAT }),
    aTask({
      id: 'auto-2',
      title: 'Weekly report',
      status: 'working',
      repeat: { ...REPEAT, paused: true },
    }),
  ],
});

function Palette({
  chooseTheme,
  returnFocusTo,
}: {
  chooseTheme: (theme: Theme) => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <CommandPalette
      chooseTheme={chooseTheme}
      open={open}
      onOpenChange={setOpen}
      returnFocusTo={returnFocusTo}
    />
  );
}

/** The palette beside a field that can have the focus as Ctrl K is pressed, and a way to take that field away. */
function Beside({ chooseTheme }: { chooseTheme: () => void }) {
  const [field, setField] = useState(true);
  return (
    <>
      {field && <input aria-label="elsewhere" />}
      <button type="button" onClick={() => setField(false)}>
        remove the field
      </button>
      <Palette chooseTheme={chooseTheme} />
    </>
  );
}

function renderPalette(options: RenderOptions = {}) {
  const chooseTheme = vi.fn();
  const rendered = renderWithOffice(<Palette chooseTheme={chooseTheme} />, {
    snapshot: SNAPSHOT,
    ...options,
  });
  return { ...rendered, chooseTheme };
}

const searchBox = () => screen.getByRole('combobox');
const options = () => screen.getAllByRole('option');
const activeOption = () =>
  options().find((option) => option.getAttribute('aria-selected') === 'true');
const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(searchBox(), { key, ...init });

/** Enter once a question has been up long enough to be answered. */
function answer() {
  act(() => vi.advanceTimersByTime(STILL_DELAY_MS));
  press('Enter');
}

async function openAndType(text: string, options: RenderOptions = {}) {
  const rendered = renderPalette(options);
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  await rendered.user.type(await screen.findByRole('combobox'), text);
  return rendered;
}

describe('CommandPalette', () => {
  beforeEach(() => localStorage.removeItem(PALETTE_KEY));

  describe('opening', () => {
    it('opens and closes with Ctrl K or ⌘K, and leaves other keys and the terminal alone', async () => {
      // Arrange
      renderPalette();
      const terminal = document.createElement('div');
      terminal.className = 'xterm';
      const inside = document.createElement('textarea');
      terminal.append(inside);
      document.body.append(terminal);

      // Act
      fireEvent.keyDown(window, { key: 'k' });
      fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
      fireEvent.keyDown(inside, { key: 'k', ctrlKey: true });
      const closedAtFirst = screen.queryByRole('dialog');
      fireEvent.keyDown(window, { key: 'K', metaKey: true });
      const opened = (await screen.findByRole('dialog', { name: 'Search and commands' }))
        .isConnected;
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

      // Assert
      expect({ closedAtFirst, opened, now: screen.queryByRole('dialog') }).toEqual({
        closedAtFirst: null,
        opened: true,
        now: null,
      });
      terminal.remove();
    });

    it('opens from its button, which names the shortcut for the computer', async () => {
      // Arrange
      const agent = vi
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue('Mozilla/5.0 (Macintosh)');
      const { user } = renderPalette();
      const button = screen.getByRole('button', { name: 'Search or do anything' });

      // Act
      await user.click(button);

      // Assert
      expect({
        title: button.getAttribute('title'),
        commands: within(screen.getByRole('group', { name: 'Commands' })).getAllByRole('option')
          .length,
      }).toEqual({ title: 'Search or do anything (⌘K)', commands: 24 });
      agent.mockRestore();
    });

    it('says Ctrl K elsewhere, and closes with Escape', async () => {
      // Arrange
      const { user } = renderPalette();
      await user.click(screen.getByRole('button', { name: 'Search or do anything' }));

      // Act
      await user.keyboard('{Escape}');

      // Assert
      expect({
        title: screen.getByRole('button', { name: 'Search or do anything' }).getAttribute('title'),
        dialog: screen.queryByRole('dialog'),
      }).toEqual({ title: 'Search or do anything (Ctrl K)', dialog: null });
    });
  });

  describe('closing', () => {
    it('gives the focus back to its button when Escape closes it', async () => {
      // Arrange
      const { user } = renderPalette();
      await user.click(screen.getByRole('button', { name: 'Search or do anything' }));

      // Act
      await user.keyboard('{Escape}');

      // Assert
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Search or do anything' }),
      );
    });

    it('gives the focus back to where it was before Ctrl K', async () => {
      // Arrange
      const field = document.createElement('input');
      document.body.append(field);
      renderPalette();
      field.focus();
      fireEvent.keyDown(field, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await eventually(() => expect(document.activeElement).toBe(field));
      field.remove();
    });

    it('gives the focus to the place it is told when what opened it has gone', async () => {
      // Arrange
      const opener = document.createElement('button');
      const fallback = document.createElement('button');
      document.body.append(opener, fallback);
      renderWithOffice(<Palette chooseTheme={vi.fn()} returnFocusTo={{ current: fallback }} />, {
        snapshot: SNAPSHOT,
      });
      opener.focus();
      fireEvent.keyDown(opener, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });
      opener.remove();

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await eventually(() => expect(document.activeElement).toBe(fallback));
      fallback.remove();
    });

    it('leaves the focus alone when what opened it has gone and it has nowhere else to go', async () => {
      // Arrange
      const opener = document.createElement('button');
      document.body.append(opener);
      renderPalette();
      opener.focus();
      fireEvent.keyDown(opener, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });
      opener.remove();

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.activeElement).toBe(document.body);
    });

    it('gives the focus back to its button after a go-to action that puts the focus nowhere, as Escape does', async () => {
      // Arrange
      const { user } = renderPalette();
      const button = screen.getByRole('button', { name: 'Search or do anything' });
      await user.click(button);
      await user.type(searchBox(), 'vat');

      // Act
      press('Enter');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

      // Assert
      expect({ at: locationSpy.current, onButton: document.activeElement === button }).toEqual({
        at: '/floors/floor-1/tasks/task-1',
        onButton: true,
      });
    });

    it('gives the focus back to where it was before Ctrl K after choosing a theme, which moves no focus', async () => {
      // Arrange
      const field = document.createElement('input');
      document.body.append(field);
      const { chooseTheme } = renderPalette();
      field.focus();
      fireEvent.keyDown(field, { key: 'k', ctrlKey: true });
      fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'dark theme' } });

      // Act
      press('Enter');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

      // Assert
      expect({ theme: chooseTheme.mock.calls, onField: document.activeElement === field }).toEqual({
        theme: [['dark']],
        onField: true,
      });
      field.remove();
    });

    it('leaves the focus in the dialog an action opens, not on its button', async () => {
      // Arrange
      const { user } = renderPalette();
      const button = screen.getByRole('button', { name: 'Search or do anything' });
      await user.click(button);
      await user.type(searchBox(), 'round the vat');

      // Act
      press('Enter');
      const dialog = await screen.findByRole('dialog', { name: 'New task' });
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

      // Assert
      expect({
        inDialog: dialog.contains(document.activeElement),
        onButton: document.activeElement === button,
      }).toEqual({ inDialog: true, onButton: false });
    });

    it('gives the focus back to its button again after an action, the next time Escape closes it', async () => {
      // Arrange
      const { user } = renderPalette();
      const button = screen.getByRole('button', { name: 'Search or do anything' });
      await user.click(button);
      await user.type(searchBox(), 'vat');
      press('Enter');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await user.click(button);

      // Act
      await user.keyboard('{Escape}');

      // Assert
      await eventually(() => expect(document.activeElement).toBe(button));
    });

    it('gives the focus back into a dialog that stays open', async () => {
      // Arrange
      const other = document.createElement('div');
      other.setAttribute('role', 'dialog');
      other.setAttribute('data-state', 'open');
      const opener = document.createElement('input');
      other.append(opener);
      const fallback = document.createElement('button');
      document.body.append(other, fallback);
      renderWithOffice(<Palette chooseTheme={vi.fn()} returnFocusTo={{ current: fallback }} />, {
        snapshot: SNAPSHOT,
      });
      opener.focus();
      fireEvent.keyDown(opener, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await eventually(() => expect(document.activeElement).toBe(opener));
      other.remove();
      fallback.remove();
    });

    it('gives the focus to the place it is told when what had it before Ctrl K was a drawing', async () => {
      // Arrange
      const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      drawing.setAttribute('tabindex', '0');
      const fallback = document.createElement('button');
      document.body.append(drawing, fallback);
      renderWithOffice(<Palette chooseTheme={vi.fn()} returnFocusTo={{ current: fallback }} />, {
        snapshot: SNAPSHOT,
      });
      drawing.focus();
      fireEvent.keyDown(drawing, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await eventually(() => expect(document.activeElement).toBe(fallback));
      drawing.remove();
      fallback.remove();
    });

    it('gives the focus to the place it is told when what opened it can no longer be seen', async () => {
      // Arrange
      const opener = document.createElement('button');
      const fallback = document.createElement('button');
      document.body.append(opener, fallback);
      renderWithOffice(<Palette chooseTheme={vi.fn()} returnFocusTo={{ current: fallback }} />, {
        snapshot: SNAPSHOT,
      });
      opener.focus();
      fireEvent.keyDown(opener, { key: 'k', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Search and commands' });
      opener.checkVisibility = () => false;

      // Act
      fireEvent.keyDown(searchBox(), { key: 'Escape' });

      // Assert
      await eventually(() => expect(document.activeElement).toBe(fallback));
      opener.remove();
      fallback.remove();
    });
  });

  describe('focus after a dialog a choice opened', () => {
    const paletteButton = () => screen.getByRole('button', { name: 'Search or do anything' });

    async function chooseSettings(user: ReturnType<typeof renderWithOffice>['user']) {
      await user.type(await screen.findByRole('combobox'), 'Office settings');
      press('Enter');
      await screen.findByRole('dialog', { name: 'Office settings' });
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Search and commands' })).toBeNull(),
      );
    }

    it('goes back to the palette button the palette was opened from', async () => {
      // Arrange
      const { user } = renderPalette();
      await user.click(paletteButton());
      await chooseSettings(user);

      // Act
      await user.keyboard('{Escape}');

      // Assert
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await eventually(() => expect(document.activeElement).toBe(paletteButton()));
    });

    it('goes back to what had the focus as Ctrl K opened the palette', async () => {
      // Arrange
      const { user } = renderWithOffice(<Beside chooseTheme={vi.fn()} />, { snapshot: SNAPSHOT });
      const field = screen.getByRole('textbox', { name: 'elsewhere' });
      await user.click(field);
      await user.keyboard('{Control>}k{/Control}');
      await chooseSettings(user);

      // Act
      await user.keyboard('{Escape}');

      // Assert
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await eventually(() => expect(document.activeElement).toBe(field));
    });

    it('goes back to the palette button when what had the focus as Ctrl K opened the palette is gone', async () => {
      // Arrange
      const { user } = renderWithOffice(<Beside chooseTheme={vi.fn()} />, { snapshot: SNAPSHOT });
      const remove = screen.getByRole('button', { name: 'remove the field' });
      await user.click(screen.getByRole('textbox', { name: 'elsewhere' }));
      await user.keyboard('{Control>}k{/Control}');
      await chooseSettings(user);
      act(() => remove.click());

      // Act
      await user.keyboard('{Escape}');

      // Assert
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.queryByRole('textbox', { name: 'elsewhere' })).toBeNull();
      await eventually(() => expect(document.activeElement).toBe(paletteButton()));
    });

    it('goes back to the palette button when nothing had the focus as Ctrl K opened the palette', async () => {
      // Arrange
      const { user } = renderPalette();
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      await chooseSettings(user);

      // Act
      await user.keyboard('{Escape}');

      // Assert
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await eventually(() => expect(document.activeElement).toBe(paletteButton()));
    });
  });

  describe('finding', () => {
    it('finds tasks, people, floors and rules with what each is, ignoring case and accents', async () => {
      // Act
      await openAndType('fín');

      // Assert
      expect({
        found: options().map((option) => option.textContent),
        last: within(screen.getByRole('group', { name: 'Start a task' })).getByRole('option')
          .textContent,
      }).toEqual({
        found: [
          'finance-reports/work/financeFloor',
          'Finance tone of voiceInstructionRule',
          'New task: fínOn orders-api, CarefulNew task',
        ],
        last: 'New task: fínOn orders-api, CarefulNew task',
      });
    });

    it('writes a rule’s title out', async () => {
      // Arrange
      const rules = [{ ...SNAPSHOT.rules[1]!, title: 'Finance\u202E tone' }];

      // Act
      await openAndType('finance', { snapshot: { ...SNAPSHOT, rules } });

      // Assert
      expect(options().map((option) => option.textContent)).toContain(
        'Finance\\u202e toneInstructionRule',
      );
    });

    it('shows a task’s status and floor and a person’s role, and opens a task’s room, remembered for next time', async () => {
      // Arrange
      const { user } = await openAndType('vat');
      const found = options().map((option) => option.textContent);

      // Act
      press('Enter');
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      await screen.findByRole('combobox');
      const recent = within(screen.getByRole('group', { name: 'Recent' }))
        .getAllByRole('option')
        .map((option) => option.textContent);
      await user.type(searchBox(), 'rui');

      // Assert
      expect({ found, at: locationSpy.current, recent, person: options()[0]?.textContent }).toEqual(
        {
          found: [
            'Fix the VAT roundingWorking · orders-apiTask',
            'Old VAT exportClosed · orders-apiTask',
            'New task: vatOn orders-api, CarefulNew task',
          ],
          at: '/floors/floor-1/tasks/task-1',
          recent: ['Fix the VAT roundingWorking · orders-apiTask'],
          person: 'Ruigone · finance-reportsPerson',
        },
      );
    });

    it('offers a sentence as a new task first, on the floor open, and starts it with the sentence', async () => {
      // Arrange
      const snapshot = {
        ...SNAPSHOT,
        floors: SNAPSHOT.floors.map((floor) => ({ ...floor, autonomy: undefined })),
      };
      await openAndType('round the vat', {
        snapshot: {
          ...snapshot,
          floors: [snapshot.floors[0]!, { ...snapshot.floors[1]!, autonomy: AUTOPILOT }],
        },
        route: '/floors/floor-2',
        path: '/floors/:floorId',
      });
      const first = options()[0]?.textContent;

      // Act
      press('Enter');

      // Assert
      expect({
        first,
        dialog: (await screen.findByRole('dialog', { name: 'New task' })).isConnected,
        prompt: screen.getByRole('textbox', { name: /what should/i }),
        remembered: localStorage.getItem(PALETTE_KEY),
      }).toEqual({
        first: 'New task: round the vatOn finance-reports, AutopilotNew task',
        dialog: true,
        prompt: expect.objectContaining({ value: 'round the vat' }),
        remembered: null,
      });
    });

    it('moves through the results with the arrows, round the ends, and with the mouse', async () => {
      // Arrange
      await openAndType('vat');

      // Act
      press('ArrowUp');
      const last = activeOption()?.textContent;
      press('ArrowDown');
      const wrapped = activeOption()?.textContent;
      fireEvent.mouseMove(options()[1]!);
      fireEvent.mouseMove(options()[1]!);
      const hovered = activeOption()?.textContent;
      fireEvent.click(options()[1]!);

      // Assert
      expect({ last, wrapped, hovered, at: locationSpy.current }).toEqual({
        last: 'New task: vatOn orders-api, CarefulNew task',
        wrapped: 'Fix the VAT roundingWorking · orders-apiTask',
        hovered: 'Old VAT exportClosed · orders-apiTask',
        at: '/floors/floor-1/tasks/task-3',
      });
    });

    it('scrolls the chosen result into view as the arrows move it, round the ends too', async () => {
      // Arrange
      const scrollIntoView =
        vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
      Element.prototype.scrollIntoView = scrollIntoView;
      const scrolled = () =>
        scrollIntoView.mock.contexts.map((element, index) => ({
          option: element.textContent,
          chosen: element.getAttribute('aria-selected'),
          options: scrollIntoView.mock.calls[index]?.[0],
        }));
      await openAndType('vat');
      scrollIntoView.mockClear();

      // Act
      press('ArrowUp');
      const onWrapUp = scrolled();
      scrollIntoView.mockClear();
      press('ArrowUp');
      const onUp = scrolled();

      // Assert
      expect({ onWrapUp, onUp }).toEqual({
        onWrapUp: [
          {
            option: 'New task: vatOn orders-api, CarefulNew task',
            chosen: 'true',
            options: { block: 'nearest' },
          },
        ],
        onUp: [
          {
            option: 'Old VAT exportClosed · orders-apiTask',
            chosen: 'true',
            options: { block: 'nearest' },
          },
        ],
      });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('scrolls the list back to its top, the group’s heading too, when the first result is chosen again', async () => {
      // Arrange
      const scrollIntoView =
        vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
      Element.prototype.scrollIntoView = scrollIntoView;
      await openAndType('vat');
      const list = screen.getByRole('listbox');
      Object.defineProperty(list, 'scrollTop', { value: 30, writable: true, configurable: true });
      press('ArrowUp');
      scrollIntoView.mockClear();

      // Act
      press('ArrowDown');

      // Assert
      expect({
        first: activeOption()?.textContent,
        top: list.scrollTop,
        rows: scrollIntoView.mock.calls,
      }).toEqual({
        first: 'Fix the VAT roundingWorking · orders-apiTask',
        top: 0,
        rows: [],
      });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
  });

  describe('files', () => {
    it('finds files on the floor by name and opens one in Files', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.foundFiles = { 'floor-1:app': ['src/app.ts', 'docs/app.md'] };
      localStorage.setItem(
        PALETTE_KEY,
        JSON.stringify({ pinned: [], recent: ['file:floor-1:docs/app.md'] }),
      );
      await openAndType('app', { client });

      // Act
      const files = await screen.findByRole('group', { name: 'Files on orders-api' });
      const listed = within(files)
        .getAllByRole('option')
        .map((option) => option.textContent);
      fireEvent.click(within(files).getAllByRole('option')[0]!);

      // Assert
      expect({ listed, at: locationSpy.current, requests: client.fileRequests }).toEqual({
        listed: ['src/app.tsorders-apiFile'],
        at: '/floors/floor-1/files?open=src%2Fapp.ts',
        requests: ['find floor-1:app'],
      });
    });

    it('looks for no files on one letter, and shows none when the search fails', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = await openAndType('a', {
        client,
        route: '/floors/floor-2',
        path: '/floors/:floorId',
      });

      // Act
      await user.type(searchBox(), 'pp');
      await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

      // Assert
      expect({
        requests: client.fileRequests,
        files: screen.queryByRole('group', { name: /Files on/ }),
      }).toEqual({
        requests: ['find floor-2:app'],
        files: null,
      });
    });
  });

  describe('playbooks and automations', () => {
    it('finds a playbook with its steps and opens it in the library', async () => {
      // Arrange
      await openAndType('bug', { snapshot: LOOPS });
      const found = screen.getByRole('option', { name: /Bug fix/ }).textContent;

      // Act
      press('Enter');

      // Assert
      expect({ found, at: locationSpy.current }).toEqual({
        found: 'Bug fix2 stepsPlaybook',
        at: '/library?tab=playbooks',
      });
    });

    it('finds an automation and opens it in automations', async () => {
      // Arrange
      await openAndType('nightly', { snapshot: LOOPS });
      const found = screen.getByRole('option', { name: /Nightly tidy/ }).textContent;

      // Act
      press('Enter');

      // Assert
      expect({ found, at: locationSpy.current }).toEqual({
        found: 'Nightly tidyorders-apiAutomation',
        at: '/floors/floor-1/tasks?view=automations',
      });
    });

    it('runs an automation now from its actions', async () => {
      // Arrange
      const { client } = await openAndType('nightly', { snapshot: LOOPS });
      press('Tab');
      const actions = options().map((option) => option.textContent);

      // Act
      fireEvent.click(screen.getByRole('option', { name: 'Run now' }));

      // Assert
      expect({ actions, commands: client.commands }).toEqual({
        actions: ['Open in automations', 'Run now', 'Pause', 'Pin'],
        commands: [{ name: 'tasks.repeatRunNow', input: { taskId: 'auto-1' } }],
      });
    });

    it('pauses an automation from its actions', async () => {
      // Arrange
      const { client } = await openAndType('nightly', { snapshot: LOOPS });
      press('Tab');

      // Act
      fireEvent.click(screen.getByRole('option', { name: 'Pause' }));

      // Assert
      expect(client.commands).toEqual([
        { name: 'tasks.repeatPause', input: { taskId: 'auto-1', paused: true } },
      ]);
    });

    it('offers no Run now on a busy automation and resumes a paused one', async () => {
      // Arrange
      const { client } = await openAndType('weekly', { snapshot: LOOPS });
      const found = screen.getByRole('option', { name: /Weekly report/ }).textContent;
      press('Tab');
      const actions = options().map((option) => option.textContent);

      // Act
      fireEvent.click(screen.getByRole('option', { name: 'Resume' }));

      // Assert
      expect({ found, actions, commands: client.commands }).toEqual({
        found: 'Weekly reportorders-api · PausedAutomation',
        actions: ['Open in automations', 'Resume', 'Pin'],
        commands: [{ name: 'tasks.repeatPause', input: { taskId: 'auto-2', paused: false } }],
      });
    });
  });

  describe('actions', () => {
    it('shows what can be done with a result on Tab, and goes back on Shift Tab or Escape', async () => {
      // Arrange
      await openAndType('fix the');

      // Act
      press('Tab');
      const actions = options().map((option) => option.textContent);
      const label = searchBox().getAttribute('aria-label');
      press('Tab');
      const stillActions = options().length;
      press('Tab', { shiftKey: true });
      const backOnShiftTab = activeOption()?.textContent;
      press('Tab');
      fireEvent.keyDown(searchBox(), { key: 'Escape' });
      const backOnEscape = activeOption()?.textContent;

      // Assert
      expect({ actions, label, stillActions, backOnShiftTab, backOnEscape }).toEqual({
        actions: ['Open the task room', 'Show on the floor', 'Stop the task', 'Pin'],
        label: 'Actions for Fix the VAT rounding',
        stillActions: 4,
        backOnShiftTab: 'Fix the VAT roundingWorking · orders-apiTask',
        backOnEscape: 'Fix the VAT roundingWorking · orders-apiTask',
      });
    });

    it('offers no stop for the floor director’s desk', async () => {
      // Arrange
      await openAndType('fix the', {
        snapshot: { ...SNAPSHOT, tasks: [aTask({ desk: true })] },
      });

      // Act
      press('Tab');

      // Assert
      expect(options().map((option) => option.textContent)).toEqual([
        'Open the task room',
        'Show on the floor',
        'Pin',
      ]);
    });

    it('asks once more before stopping a task, and forgets the question on moving away', async () => {
      // Arrange
      const { client } = await openAndType('fix the');
      press('Tab');
      press('ArrowDown');
      press('ArrowDown');

      // Act
      press('Enter');
      const asking = activeOption()?.textContent;
      press('ArrowUp');
      press('ArrowDown');
      const forgotten = activeOption()?.textContent;
      press('Enter');
      press('Enter');

      // Assert
      expect({
        asking,
        forgotten,
        commands: client.commands,
        open: screen.queryByRole('dialog'),
      }).toEqual({
        asking: 'Press Enter again to confirm: Stop the task',
        forgotten: 'Stop the task',
        commands: [{ name: 'tasks.stop', input: { taskId: 'task-1' } }],
        open: null,
      });
    });

    it('pins a result, which then comes first, before the recent ones', async () => {
      // Arrange
      localStorage.setItem(
        PALETTE_KEY,
        JSON.stringify({ pinned: [], recent: ['floor:floor-2', 'person:staff-1'] }),
      );
      const { user } = await openAndType('ada');
      press('Tab');
      fireEvent.click(screen.getByRole('option', { name: 'Pin' }));
      const unpin = screen.getByRole('option', { name: 'Unpin' }).isConnected;
      press('Escape');

      // Act
      await user.clear(searchBox());

      // Assert
      expect({
        unpin,
        pinned: within(screen.getByRole('group', { name: 'Pinned' })).getByRole('option')
          .textContent,
        mark: within(screen.getByRole('group', { name: 'Pinned' }))
          .getByLabelText('Pinned')
          .tagName.toLowerCase(),
        recent: within(screen.getByRole('group', { name: 'Recent' }))
          .getAllByRole('option')
          .map((option) => option.textContent),
      }).toEqual({
        unpin: true,
        pinned: 'AdaSoftware Engineer · orders-apiPerson',
        mark: 'svg',
        recent: ['finance-reports/work/financeFloor'],
      });
    });

    it('unpins a pinned result', async () => {
      // Arrange
      localStorage.setItem(PALETTE_KEY, JSON.stringify({ pinned: ['person:staff-1'], recent: [] }));
      await openAndType('ada');
      press('Tab');

      // Act
      fireEvent.click(screen.getByRole('option', { name: 'Unpin' }));

      // Assert
      expect(localStorage.getItem(PALETTE_KEY)).toBe(JSON.stringify({ pinned: [], recent: [] }));
    });

    it.each([
      ['Fix the VAT', 1, '/floors/floor-1?person=staff-1&task=task-1'],
      ['market brief', 1, '/floors/floor-2?task=task-2'],
      ['ada', 0, '/floors/floor-1?person=staff-1'],
      ['finance-reports', 0, '/floors/floor-2'],
      ['finance-reports', 2, '/floors/floor-2/tasks'],
      ['finance-reports', 3, '/floors/floor-2/files'],
      ['finance-reports', 4, '/library?tab=rules'],
      ['finance tone', 0, '/library?tab=rules'],
      ['never touch', 0, '/library?tab=rules'],
    ])('runs the action of “%s” at %s', async (text, index, at) => {
      // Arrange
      await openAndType(text);
      press('Tab');

      // Act
      fireEvent.click(options()[index]!);

      // Assert
      expect(locationSpy.current).toBe(at);
    });

    it('writes to the floor director from their give-work action instead of opening a new task', async () => {
      // Arrange
      await openAndType('ada', {
        snapshot: {
          ...SNAPSHOT,
          floors: SNAPSHOT.floors.map((floor) =>
            floor.id === 'floor-1' ? { ...floor, lead: { staffId: 'staff-1', since: NOW } } : floor,
          ),
        },
      });
      press('Tab');

      // Act
      const action = options()[1]!;
      fireEvent.click(action);

      // Assert
      expect({
        action: action.textContent,
        dialog: (await screen.findByRole('dialog', { name: 'Message Ada, the floor director' }))
          .isConnected,
      }).toEqual({ action: 'Message the floor director', dialog: true });
    });

    it.each([
      ['ada', 1, 'Give Ada a task'],
      ['ada', 2, 'Edit Ada'],
      ['finance-reports', 1, 'New task'],
    ])('opens a dialog from the action of “%s” at %s', async (text, index, title) => {
      // Arrange
      await openAndType(text);
      press('Tab');

      // Act
      fireEvent.click(options()[index]!);

      // Assert
      expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument();
    });
  });

  describe('commands', () => {
    it.each([
      ['Open tasks', '/floors/floor-1/tasks'],
      ['Open files', '/floors/floor-1/files'],
      ['Open rules', '/library?tab=rules'],
      ['Open autonomy', '/library?tab=rules&rules=autonomy'],
      ['Open review', '/review'],
      ['Open usage', '/usage'],
      ['Open the library', '/library'],
      ['Open connections', '/library?tab=connections'],
      ['Open apps', '/library?tab=apps'],
      ['Open agent types', '/library?tab=agentTypes'],
      ['Open harnesses', '/harnesses'],
    ])('goes where “%s” says', async (command, at) => {
      // Arrange
      await openAndType(command);

      // Act
      press('Enter');

      // Assert
      expect(locationSpy.current).toBe(at);
    });

    it.each([
      ['New task', 'New task'],
      ['Add a floor', 'Add a floor'],
      ['Add a department', 'Add a department'],
      ['Office settings', 'Office settings'],
      ['What happened since I left?', 'What happened since you left'],
      ['What happened in the last 4 hours?', 'What happened in the last 4 hours'],
      ['What happened in the last day?', 'What happened in the last day'],
    ])('opens the dialog of “%s”', async (command, title) => {
      // Arrange
      await openAndType(command);

      // Act
      press('Enter');

      // Assert
      expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument();
    });

    it.each([
      ['Use the light theme', 'light'],
      ['Use the dark theme', 'dark'],
      ['Follow the system theme', 'system'],
    ])('chooses the theme with “%s”', async (command, theme) => {
      // Arrange
      const { chooseTheme } = await openAndType(command);

      // Act
      press('Enter');

      // Assert
      expect(chooseTheme).toHaveBeenCalledWith(theme);
    });

    it('offers no firing of a lounge, even with someone without work on the floor', async () => {
      // Arrange
      const idle = {
        ...SNAPSHOT,
        staff: [...SNAPSHOT.staff, aPerson({ id: 'staff-9', name: 'Idle Ida' })],
      };

      // Act
      await openAndType('Fire everyone', { snapshot: idle });

      // Assert
      expect(options().map((option) => option.textContent)).toEqual([
        'New task: Fire everyoneOn orders-api, CarefulNew task',
      ]);
    });

    it('names the department command in Portuguese, and offers no firing of the rest room', async () => {
      // Arrange
      const crowded = {
        ...SNAPSHOT,
        staff: [...SNAPSHOT.staff, aPerson({ id: 'staff-9', name: 'Idle Ida' })],
      };
      const { user } = renderPalette({ snapshot: crowded });
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      const box = await screen.findByRole('combobox');

      // Act
      await user.type(box, 'departamento');
      const department = options()[0]?.textContent;
      await user.clear(box);
      await user.type(box, 'Despedir todos');
      const lounge = options().map((option) => option.textContent);

      // Assert
      expect({ department, lounge }).toEqual({
        department: 'Adicionar um departamentoComando',
        lounge: ['Nova tarefa: Despedir todosEm orders-api, CuidadosoNova tarefa'],
      });
    });

    it('opens an app of the floor and runs its commands switched on', async () => {
      // Arrange
      const snapshot = {
        ...SNAPSHOT,
        apps: [anApp(), anApp({ id: 'app-2', title: 'Elsewhere', floorId: 'floor-2' })],
      };
      const { client, user } = await openAndType('Run Release', { snapshot });
      const found = options().map((option) => option.textContent);

      // Act
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      press('Enter');
      answer();
      vi.useRealTimers();
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      await user.type(await screen.findByRole('combobox'), 'Open app');
      const apps = options().map((option) => option.textContent);
      press('Enter');

      // Assert
      expect({
        found,
        apps,
        sent: client.commands,
        dialog: (await screen.findByRole('dialog', { name: 'Release notes' })).isConnected,
      }).toEqual({
        found: expect.arrayContaining([expect.stringContaining('Run Release notes: Refresh')]),
        apps: expect.arrayContaining([expect.stringContaining('Open app: Release notes')]),
        sent: [
          {
            name: 'apps.run',
            input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
          },
          { name: 'apps.page', input: { appId: 'app-1' } },
        ],
        dialog: true,
      });
    });

    it('switches the language', async () => {
      // Arrange
      await openAndType('Switch to');

      // Act
      press('Enter');

      // Assert
      expect(i18n.language).toBe('pt-PT');
    });
  });

  describe('an app’s command', () => {
    const LINE = `npm run notes -- ${'--since=last-release '.repeat(20)}--publish`;
    const RUN_SENT = {
      name: 'apps.run',
      input: { appId: 'app-1', command: 'refresh', floorId: 'floor-1', mark: 'person' },
    };
    const releaseApp = (run: string) =>
      anApp({ commands: [{ name: 'refresh', title: 'Refresh', run, state: false }] });
    const withApp = (run: string) => ({ ...SNAPSHOT, apps: [releaseApp(run)] });
    const openOnCommand = async (run = LINE) => {
      const opened = await openAndType('Run Release', { snapshot: withApp(run) });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      return opened;
    };
    const chosen = () => activeOption() as HTMLElement;

    it('shows its command line in the list, with what would not show written out', async () => {
      // Act
      await openOnCommand('make \u202E# x');

      // Assert
      expect(within(chosen()).getByText('make \\u202e# x')).toBeInTheDocument();
    });

    it('runs nothing on the first Enter and shows the whole line, then runs on the second', async () => {
      // Arrange
      const { client } = await openOnCommand();

      // Act
      press('Enter');
      const asked = {
        sent: [...client.commands],
        option: chosen().textContent,
        line: within(chosen()).getByText(LINE).className,
        said: screen.getAllByRole('status')[0]?.textContent,
      };
      answer();

      // Assert
      expect({ asked, sent: client.commands }).toEqual({
        asked: {
          sent: [],
          option: expect.stringContaining(
            'Press Enter again to confirm: Run Release notes: Refresh',
          ),
          line: expect.stringMatching(/^(?!.*truncate).*break-all.*whitespace-pre-wrap/),
          said: expect.stringContaining(LINE),
        },
        sent: [RUN_SENT],
      });
    });

    it('takes no Enter as the answer until the question has been up a moment', async () => {
      // Arrange
      const { client } = await openOnCommand();
      press('Enter');

      // Act
      act(() => vi.advanceTimersByTime(STILL_DELAY_MS - 1));
      press('Enter');
      const early = [...client.commands];
      act(() => vi.advanceTimersByTime(1));
      press('Enter');

      // Assert
      expect({ early, sent: client.commands }).toEqual({ early: [], sent: [RUN_SENT] });
    });

    it('asks first among its actions too', async () => {
      // Arrange
      const { client } = await openOnCommand();
      press('Tab');

      // Act
      press('Enter');
      const asked = { sent: [...client.commands], option: chosen().textContent };
      answer();

      // Assert
      expect({ asked, sent: client.commands }).toEqual({
        asked: { sent: [], option: expect.stringContaining(LINE) },
        sent: [RUN_SENT],
      });
    });

    it('asks first when clicked, and takes neither a double click nor a held key as the answer', async () => {
      // Arrange
      const { client } = await openOnCommand();

      // Act
      fireEvent.click(chosen(), { detail: 1 });
      fireEvent.click(chosen(), { detail: 2 });
      press('Enter', { repeat: true });
      const held = [...client.commands];
      fireEvent.click(chosen(), { detail: 1 });

      // Assert
      expect({ held, sent: client.commands }).toEqual({ held: [], sent: [RUN_SENT] });
    });

    it('asks again when the line changed since it was shown', async () => {
      // Arrange
      const { client } = await openOnCommand('make notes');
      press('Enter');

      // Act
      act(() => {
        client.emit({ type: 'snapshot', snapshot: withApp('make publish') });
      });
      press('Enter');
      const sent = [...client.commands];

      // Assert
      expect({ sent, line: within(chosen()).getByText('make publish').isConnected }).toEqual({
        sent: [],
        line: true,
      });
    });

    it('scrolls a line taller than the list with Page Down and Page Up', async () => {
      // Arrange
      await openOnCommand();
      const list = screen.getByRole('listbox');
      Object.defineProperty(list, 'clientHeight', { value: 100 });
      press('PageDown');
      const before = list.scrollTop;
      press('Enter');

      // Act
      press('PageDown');
      press('PageDown');
      press('PageUp');

      // Assert
      expect([before, list.scrollTop]).toEqual([0, 80]);
    });

    it('keeps the focus in the search field when clicked, so Enter answers', async () => {
      // Arrange
      const { client, user } = await openOnCommand();

      // Act
      await user.click(chosen());
      const kept = document.activeElement === searchBox();
      answer();

      // Assert
      expect({ kept, sent: client.commands }).toEqual({
        kept: true,
        sent: [RUN_SENT],
      });
    });

    /** A list 100 high, over a command line whose end is where `end` puts it. */
    function tallLine() {
      let bottom = 300;
      const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        if (this.matches('[data-asked-line]')) return new DOMRect(0, 0, 10, bottom);
        return new DOMRect(0, 0, 10, this.matches('[role="listbox"]') ? 100 : 0);
      });
      onTestFinished(() => spy.mockRestore());
      return (next: number) => {
        bottom = next;
      };
    }
    const MORE = 'More below: scroll, or press Page Down';
    /** The words as the footer shows them, and as the live region of their own says them. */
    const hint = () => screen.queryByText(MORE, { ignore: '[role="status"]' });
    const status = (region: number) => () => screen.getAllByRole('status')[region]?.textContent;
    const question = status(0);
    const more = status(1);

    it('says there is more below, and takes no answer until the end of the line was shown', async () => {
      // Arrange
      const end = tallLine();
      const { client } = await openOnCommand();

      // Act
      press('Enter');
      answer();
      fireEvent.click(chosen(), { detail: 1 });
      const unread = {
        sent: [...client.commands],
        hint: hint() !== null,
        said: more(),
        // The question's own words stay as they are, so it is not read again.
        question: question(),
      };
      end(100);
      fireEvent.scroll(screen.getByRole('listbox'));
      const read = {
        hint: hint(),
        said: more(),
      };
      // Scrolled back up, it has still been shown.
      end(300);
      fireEvent.scroll(screen.getByRole('listbox'));
      answer();

      // Assert
      expect({ unread, read, sent: client.commands }).toEqual({
        unread: {
          sent: [],
          hint: true,
          said: MORE,
          question: `Press Enter again to confirm: Run Release notes: Refresh. ${LINE}`,
        },
        read: { hint: null, said: '' },
        sent: [RUN_SENT],
      });
    });

    it('takes the answer once Page Down has shown the end', async () => {
      // Arrange
      const end = tallLine();
      const { client } = await openOnCommand();
      press('Enter');

      // Act
      end(90);
      press('PageDown');
      const left = hint();
      answer();

      // Assert
      expect({ left, sent: client.commands }).toEqual({ left: null, sent: [RUN_SENT] });
    });

    it('names the command in what it says, apart from its line, among its actions too', async () => {
      // Arrange
      await openOnCommand('make notes');
      press('Tab');

      // Act
      press('Enter');

      // Assert
      expect(screen.getAllByRole('status')[0]?.textContent).toBe(
        'Press Enter again to confirm: Run Release notes: Refresh. make notes',
      );
    });
  });

  describe('an office without floors', () => {
    it('finds the rules, opens them on the first page, and says when nothing matches', async () => {
      // Arrange
      const { user } = await openAndType('zzz', {
        snapshot: aSnapshot({ floors: [], staff: [], rules: [A_RULE] }),
      });
      const nothing = screen.getByText(
        'Nothing matches. Add a floor to start tasks from here.',
      ).isConnected;
      press('ArrowDown');
      press('Enter');
      press('Tab');
      const activeDescendant = searchBox().getAttribute('aria-activedescendant');

      // Act
      await user.clear(searchBox());
      await user.type(searchBox(), 'never');
      press('Enter');

      // Assert
      expect({ nothing, activeDescendant, at: locationSpy.current }).toEqual({
        nothing: true,
        activeDescendant: null,
        at: '/',
      });
    });
  });
});
