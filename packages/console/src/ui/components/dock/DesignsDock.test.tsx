import type { DesignView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aDeck, aFloor, aMockup, aSnapshot, aTask } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { Dock } from './Dock';
import { useDock } from './DockControl';
import { type DockState, MAX_DESIGN_TABS, readDock } from './DockState';

const PAGES = [
  { key: 'a/s1', html: '<p>Cart A</p>' },
  { key: 'b/s1', html: '<p>Cart B</p>' },
  { key: 'b/s2', html: '<p>Pay B</p>' },
  { key: 'slide-1', html: '<h1>Checkout</h1>' },
  { key: 'slide-2', html: '<h1>Rollout</h1>' },
  { key: 'slide-3', html: '<h1>Risks</h1>' },
];

function renderDesigns(
  dock: Partial<DockState>,
  snapshot: OfficeSnapshot = aSnapshot({ tasks: [aTask()], designs: [aMockup(), aDeck()] }),
) {
  const client = new FakeOfficeClient();
  client.commandResults['designs.pages'] = Ok(PAGES);
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({ open: true, pane: 'designs', width: 600, people: [], designs: [], ...dock }),
  );
  return renderWithOffice(<Dock />, {
    client,
    snapshot,
    route: '/floors/floor-1',
    path: '/floors/:floorId',
  });
}

const tabs = (pane: 'designs' | 'presentations' = 'designs') =>
  within(
    screen.getByRole('tablist', { name: pane === 'designs' ? 'Design tabs' : 'Presentation tabs' }),
  )
    .getAllByRole('tab')
    .map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]);

/** The page shown, once its HTML arrived. */
const frame = async () => {
  await waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
  return document.querySelector('iframe')!;
};

function Edit({ label, edit }: { label: string; edit: (now: DockState) => DockState }) {
  const { change } = useDock();
  return (
    <button type="button" onClick={() => change(edit)}>
      {label}
    </button>
  );
}

describe('DesignsDock', () => {
  it.each([
    ['designs', 'Open another design', 'Ada · Checkout', { design: 'design-1' }],
    ['presentations', 'Open another presentation', 'Ada · Plan', { deck: 'deck-1' }],
  ] as const)(
    'lists the floor’s %s of its kind to open when none is open',
    async (pane, more, name, kept) => {
      // Arrange
      const { user } = renderDesigns({ pane, designs: ['gone'] });

      // Act
      await user.click(screen.getByRole('button', { name: more }));
      const listed = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
      await user.click(screen.getByRole('menuitem', { name }));

      // Assert
      expect({ listed, tabs: tabs(pane), kept: readDock(localStorage.getItem(DOCK_KEY)) }).toEqual({
        listed: [name],
        tabs: [[name, 'true']],
        kept: expect.objectContaining(kept),
      });
    },
  );

  it.each([
    ['designs', /When someone draws a mock-up on this floor/, 'Open another design'],
    ['presentations', /When someone makes a slide deck on this floor/, 'Open another presentation'],
  ] as const)('says what shows in %s when the floor has none', (pane, hint, more) => {
    // Act
    renderDesigns({ pane }, aSnapshot());

    // Assert
    expect({
      hint: screen.getByText(hint) instanceof HTMLElement,
      more: screen.queryByRole('button', { name: more }),
    }).toEqual({ hint: true, more: null });
  });

  it('has a tab per open mock-up with who drew it, shows the newest, and closes one, leaving decks to Presentations', async () => {
    // Arrange
    const { user } = renderDesigns(
      { designs: ['design-1', 'deck-1', 'design-2'] },
      aSnapshot({
        tasks: [aTask()],
        designs: [aMockup(), aMockup({ id: 'design-2', title: 'Cart' }), aDeck()],
      }),
    );
    const before = tabs();

    // Act
    await user.click(screen.getByRole('tab', { name: 'Ada · Checkout' }));
    const picked = readDock(localStorage.getItem(DOCK_KEY)).design;
    await user.click(screen.getByRole('button', { name: 'Close Cart' }));

    // Assert
    expect({ before, picked, after: tabs() }).toEqual({
      picked: 'design-1',
      before: [
        ['Ada · Checkout', 'false'],
        ['Ada · Cart', 'true'],
      ],
      after: [['Ada · Checkout', 'true']],
    });
  });

  it('has a tab per open deck in Presentations, each remembering the one shown', async () => {
    // Arrange
    const { user } = renderDesigns(
      { pane: 'presentations', designs: ['design-1', 'deck-1', 'deck-2'], design: 'design-1' },
      aSnapshot({
        tasks: [aTask()],
        designs: [aMockup(), aDeck(), aDeck({ id: 'deck-2', title: 'Report' })],
      }),
    );
    const before = tabs('presentations');

    // Act
    await user.click(screen.getByRole('tab', { name: 'Ada · Plan' }));
    const picked = readDock(localStorage.getItem(DOCK_KEY));
    await user.click(screen.getByRole('button', { name: 'Close Plan' }));

    // Assert
    expect({ before, picked: [picked.deck, picked.design], after: tabs('presentations') }).toEqual({
      before: [
        ['Ada · Plan', 'false'],
        ['Ada · Report', 'true'],
      ],
      picked: ['deck-1', 'design-1'],
      after: [['Ada · Report', 'true']],
    });
  });

  describe('a mock-up', () => {
    it('shows the option picked, else the first, its screen in a sandbox at a desktop width', async () => {
      // Act
      renderDesigns({ designs: ['design-1'] });
      const shown = await frame();

      // Assert
      expect({
        title: shown.title,
        sandbox: shown.getAttribute('sandbox'),
        page: shown.getAttribute('srcdoc'),
        width: shown.style.width,
        drawn: screen.getByText('Mock-up · drawn by Ada') instanceof HTMLElement,
      }).toEqual({
        title: 'Cart, Checkout',
        sandbox: 'allow-scripts allow-forms',
        page: expect.stringMatching(/Content-Security-Policy.*<p>Cart A<\/p>/s),
        width: '1280px',
        drawn: true,
      });
    });

    it('switches options, screens and widths, and sends the user’s pick to whoever drew it', async () => {
      // Arrange
      const { user, client } = renderDesigns({ designs: ['design-1'] });
      await frame();

      // Act
      await user.click(screen.getByRole('radio', { name: /B\s*Steps/ }));
      await user.click(screen.getByRole('button', { name: 'Pay' }));
      await user.click(screen.getByRole('radio', { name: 'Phone' }));
      await user.click(screen.getByRole('button', { name: 'Pick B' }));

      // Assert
      const shown = await frame();
      expect({
        page: shown.getAttribute('srcdoc'),
        width: shown.style.width,
        summary: screen.getByText('A step per page.') instanceof HTMLElement,
        vote: client.commands.find((command) => command.name === 'designs.vote')?.input,
      }).toEqual({
        page: expect.stringContaining('<p>Pay B</p>'),
        width: '390px',
        summary: true,
        vote: { designId: 'design-1', optionId: 'b' },
      });
    });

    it('opens the screen a link in the page asks for, heeding only its own page', async () => {
      // Arrange
      const { user } = renderDesigns({ designs: ['design-1'] });
      await frame();
      await user.click(screen.getByRole('radio', { name: /B\s*Steps/ }));
      const page = await frame();
      const ask = (data: unknown, source: MessageEventSource | null = page.contentWindow) =>
        act(() => window.dispatchEvent(new MessageEvent('message', { data, source })));
      const shown = () =>
        within(screen.getByRole('navigation', { name: 'Screens' }))
          .getAllByRole('button')
          .find((button) => button.getAttribute('aria-current'))?.textContent;

      // Act
      ask({ type: 'cubo:screen', screen: 'Pay' }, window);
      const elsewhere = shown();
      ask({ type: 'cubo:screen', screen: 'Nowhere' });
      ask({ type: 'other', screen: 'Pay' });
      const unknown = shown();
      ask({ type: 'cubo:screen', screen: 'pay' });

      // Assert
      expect({
        elsewhere,
        unknown,
        opened: shown(),
        links: (await frame()).getAttribute('srcdoc')?.includes('cubo:screen'),
      }).toEqual({ elsewhere: 'Cart', unknown: 'Cart', opened: 'Pay', links: true });
    });

    it('opens the screen full size to try it, switching screens and widths there too', async () => {
      // Arrange
      const { user } = renderDesigns({ designs: ['design-1'] });
      await frame();
      await user.click(screen.getByRole('radio', { name: /B\s*Steps/ }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Try it full size' }));
      const full = screen.getByRole('dialog', { name: 'Checkout: option B (Steps) · Cart' });
      await user.click(within(full).getByRole('button', { name: 'Pay' }));
      await user.click(within(full).getByRole('radio', { name: 'Tablet' }));

      // Assert
      const page = within(full).getByTitle('Pay, Checkout');
      expect({
        said: within(full).getByText(/^Try it as it would work/) instanceof HTMLElement,
        page: page.getAttribute('srcdoc'),
        sandbox: page.getAttribute('sandbox'),
        width: page.style.width,
      }).toEqual({
        said: true,
        page: expect.stringContaining('<p>Pay B</p>'),
        sandbox: 'allow-scripts allow-forms',
        width: '820px',
      });
    });

    it('marks the option the user picked', async () => {
      // Act
      renderDesigns(
        { designs: ['design-1'] },
        aSnapshot({ tasks: [aTask()], designs: [aMockup({ vote: { optionId: 'b', at: '' } })] }),
      );

      await settle();

      // Assert
      expect({
        picked: screen.getByText('You picked B') instanceof HTMLElement,
        mark: screen.getByLabelText('Picked') instanceof SVGElement,
      }).toEqual({ picked: true, mark: true });
    });

    it('shows a single option without asking for a pick, and goes back to a desktop width', async () => {
      // Arrange
      const { user } = renderDesigns(
        { designs: ['design-1'] },
        aSnapshot({ tasks: [aTask()], designs: [aMockup({ options: [aMockup().options[0]!] })] }),
      );
      await user.click(screen.getByRole('radio', { name: 'Tablet' }));
      const tablet = (await frame()).style.width;

      // Act
      await user.click(screen.getByRole('radio', { name: 'Desktop' }));

      // Assert
      expect({
        tablet,
        desktop: (await frame()).style.width,
        pick: screen.queryByRole('button', { name: /^Pick/ }),
        options: screen.queryByRole('group', { name: 'Options' }),
      }).toEqual({ tablet: '820px', desktop: '1280px', pick: null, options: null });
    });

    it('sends feedback on what is shown to whoever drew it', async () => {
      // Arrange
      const { user, client } = renderDesigns({ designs: ['design-1'] });
      await user.click(screen.getByRole('radio', { name: /B\s*Steps/ }));

      // Act
      await user.type(
        screen.getByLabelText('Ask Ada to change option B (Steps) · Cart'),
        'Bigger buttons{Enter}',
      );

      // Assert
      expect({
        sent: client.commands.find((command) => command.name === 'designs.feedback')?.input,
        said: screen.getByText('Sent to Ada.') instanceof HTMLElement,
      }).toEqual({
        sent: { designId: 'design-1', text: 'Bigger buttons', optionId: 'b', screenId: 's1' },
        said: true,
      });
    });

    it('sends nothing blank, and keeps what was written when it is refused', async () => {
      // Arrange
      const { user, client } = renderDesigns({ designs: ['design-1'] });
      client.commandResults['designs.feedback'] = Fail(
        new OfficeFailure({ name: 'InvalidDesignFailure' }),
      );
      const box = screen.getByLabelText('Ask Ada to change option A (One page) · Cart');

      // Act
      await user.type(box, '   {Enter}');
      const blank = client.commands.filter((command) => command.name === 'designs.feedback').length;
      await user.type(box, 'Calmer');
      await user.click(screen.getByRole('button', { name: 'Send' }));

      // Assert
      expect(blank).toBe(0);
      expect(box).toHaveValue('   Calmer');
    });

    it('takes no feedback once the task that drew it is over', async () => {
      // Act
      renderDesigns(
        { designs: ['design-1'] },
        aSnapshot({ tasks: [aTask({ status: 'closed' })], designs: [aMockup()] }),
      );

      await settle();

      // Assert
      expect(screen.getByText(/The task that drew this is over/)).toBeInTheDocument();
    });

    it('opens its task, and deletes it once asked twice', async () => {
      // Arrange
      const { user, client } = renderDesigns({ designs: ['design-1'] });
      await user.click(screen.getByRole('button', { name: 'Delete this design' }));
      await user.click(screen.getByRole('button', { name: 'Keep it' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Delete this design' }));
      await user.click(screen.getByRole('button', { name: 'Delete for good' }));
      await user.click(screen.getByRole('button', { name: 'Open task' }));

      // Assert
      expect({
        removed: client.commands
          .filter((command) => command.name === 'designs.remove')
          .map((command) => command.input),
        url: locationSpy.current,
      }).toEqual({ removed: [{ designId: 'design-1' }], url: '/floors/floor-1/tasks/task-1' });
    });
  });

  describe('a deck', () => {
    it('shows a slide at a time with its notes, moved through with the buttons, the list and the keys', async () => {
      // Arrange
      const { user } = renderDesigns({ pane: 'presentations', designs: ['deck-1'] });
      const notes = screen.getByText('Say why.') instanceof HTMLElement;

      // Act
      await user.click(screen.getByRole('button', { name: 'Next slide' }));
      const second = screen
        .getByRole('region', { name: /^Slide 2 of 3/ })
        .getAttribute('aria-label');
      await user.click(screen.getByRole('button', { name: /Risks/ }));
      const third = screen.getByRole('region', { name: /^Slide/ });
      third.focus();
      await user.keyboard('{ArrowLeft}');
      await user.keyboard('{Home}');
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowLeft}');
      await user.keyboard('{ArrowLeft}');
      await user.click(screen.getByRole('button', { name: 'Previous slide' }));

      // Assert
      expect({
        notes,
        second,
        page: (await frame()).getAttribute('srcdoc'),
        at: screen.getByText('1 / 3') instanceof HTMLElement,
        first: screen.getByRole('button', { name: 'Previous slide' }).hasAttribute('disabled'),
      }).toEqual({
        notes: true,
        second: 'Slide 2 of 3: Rollout',
        page: expect.stringContaining('<h1>Checkout</h1>'),
        at: true,
        first: true,
      });
    });

    it('opens the mock-up a slide points to, on the option and screen it names', async () => {
      // Arrange
      const { user } = renderDesigns({ pane: 'presentations', designs: ['deck-1'] });

      // Act
      await user.click(screen.getByRole('button', { name: 'Open Checkout, option B' }));

      // Assert
      expect({
        pane: readDock(localStorage.getItem(DOCK_KEY)).pane,
        tabs: tabs(),
        option: screen.getByRole('radio', { name: /B\s*Steps/ }).getAttribute('aria-checked'),
        screen: screen.getByRole('button', { name: 'Pay' }).getAttribute('aria-current'),
      }).toEqual({
        pane: 'designs',
        tabs: [['Ada · Checkout', 'true']],
        option: 'true',
        screen: 'true',
      });
    });

    it('opens a mock-up a slide points to without an option, and says nothing of one that is gone', async () => {
      // Arrange
      const { user } = renderDesigns(
        { pane: 'presentations', designs: ['deck-1'] },
        aSnapshot({
          tasks: [aTask()],
          designs: [
            aMockup(),
            aDeck({
              slides: [
                aDeck().slides[1]!,
                { id: 'slide-4', title: 'Old', mockup: { designId: 'gone' } },
              ],
            }),
          ],
        }),
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Next slide' }));
      const gone = screen.queryByRole('button', { name: /^Open .*Checkout/ });
      await user.click(screen.getByRole('button', { name: 'Previous slide' }));
      await user.click(screen.getByRole('button', { name: 'Open Checkout' }));

      // Assert
      expect({ gone, shown: tabs().at(-1) }).toEqual({
        gone: null,
        shown: ['Ada · Checkout', 'true'],
      });
    });

    it('presents the slides full screen', async () => {
      // Arrange
      const { user } = renderDesigns({ pane: 'presentations', designs: ['deck-1'] });
      const requestFullscreen = vi.fn().mockResolvedValue(undefined);
      HTMLElement.prototype.requestFullscreen = requestFullscreen;

      // Act
      await user.click(screen.getByRole('button', { name: 'Present full screen' }));

      // Assert
      expect(requestFullscreen).toHaveBeenCalledTimes(1);
    });

    it('sends feedback on the slide shown', async () => {
      // Arrange
      const { user, client } = renderDesigns({ pane: 'presentations', designs: ['deck-1'] });

      // Act
      await user.type(
        screen.getByLabelText('Ask Ada to change slide 1 (Checkout)'),
        'Fewer words{Enter}',
      );

      // Assert
      expect(client.commands.find((command) => command.name === 'designs.feedback')?.input).toEqual(
        {
          designId: 'deck-1',
          text: 'Fewer words',
          slideId: 'slide-1',
        },
      );
    });
  });

  it('reads no pages for a design closed before they came', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('designs.pages');
    localStorage.setItem(
      DOCK_KEY,
      JSON.stringify({
        open: true,
        pane: 'designs',
        width: 600,
        people: [],
        designs: ['design-1'],
      }),
    );
    const { unmount } = renderWithOffice(<Dock />, {
      client,
      snapshot: aSnapshot({ tasks: [aTask()], designs: [aMockup()] }),
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });

    // Act
    unmount();
    await act(async () => client.releaseCommands());

    // Assert
    expect(client.commands.map((command) => command.name)).toEqual(['designs.pages']);
  });

  it('exports the deck to a file in the user’s language, saying it is busy meanwhile', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['designs.pages'] = Ok(PAGES);
    client.commandResults['designs.export'] = Ok({
      fileName: 'plan.pptx',
      mimeType: 'application/pdf',
      data: 'UEs=',
    });
    client.heldCommands.add('designs.export');
    localStorage.setItem(
      DOCK_KEY,
      JSON.stringify({
        open: true,
        pane: 'presentations',
        width: 600,
        people: [],
        designs: ['deck-1'],
      }),
    );
    URL.createObjectURL = vi.fn(() => 'blob:plan');
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const { user } = renderWithOffice(<Dock />, {
      client,
      snapshot: aSnapshot({ tasks: [aTask()], designs: [aMockup(), aDeck()] }),
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });
    await frame();

    // Act
    await user.click(screen.getByRole('button', { name: 'Export' }));
    const formats = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
    await user.click(screen.getByRole('menuitem', { name: 'Slides (.pptx)' }));
    const busy = screen.getByRole('button', { name: 'Exporting…' }).hasAttribute('disabled');
    await act(async () => client.releaseCommands());

    // Assert
    expect({
      formats,
      busy,
      sent: client.commands
        .filter((command) => command.name === 'designs.export')
        .map((command) => command.input),
      saved: click.mock.calls.length,
      again: screen.getByRole('button', { name: 'Export' }).hasAttribute('disabled'),
    }).toEqual({
      formats: ['Slides (.pptx)', 'PDF', 'Web page (.html)'],
      busy: true,
      sent: [{ designId: 'deck-1', format: 'pptx', language: 'en' }],
      saved: 1,
      again: false,
    });
    click.mockRestore();
  });

  it('saves nothing when the deck could not be exported', async () => {
    // Arrange
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const { user } = renderDesigns({ pane: 'presentations', designs: ['deck-1'] });
    await frame();

    // Act
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await user.click(await screen.findByRole('menuitem', { name: 'PDF' }));

    // Assert
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  describe('arrivals', () => {
    const TWO_FLOORS = {
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
    };
    const kept = () => readDock(localStorage.getItem(DOCK_KEY));
    const drawn = async (client: FakeOfficeClient, designs: DesignView[]) => {
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ ...TWO_FLOORS, tasks: [aTask()], designs }),
        }),
      );
      await settle();
    };
    const start = (dock: Partial<DockState>, designs: DesignView[] = [aMockup()]) =>
      renderDesigns(dock, aSnapshot({ ...TWO_FLOORS, tasks: [aTask()], designs }));

    it('adds a tab for each design drawn or drawn again, on any floor, with a badge on the closed dock', async () => {
      // Arrange
      const { client } = start({ open: false });

      // Act
      await drawn(client, [
        aMockup({ version: 2 }),
        aDeck(),
        aDeck({ id: 'elsewhere', floorId: 'floor-2' }),
      ]);

      // Assert
      expect(kept().designs).toEqual(['design-1', 'deck-1', 'elsewhere']);
    });

    it('opens the closed dock on Designs showing a mock-up drawn on this floor', async () => {
      // Arrange
      const { client } = start({ open: false, pane: 'terminal' }, []);

      // Act
      await drawn(client, [aMockup()]);

      // Assert
      expect(kept()).toEqual(
        expect.objectContaining({ open: true, pane: 'designs', design: 'design-1' }),
      );
    });

    it('opens the dock on Presentations showing a deck drawn on this floor', async () => {
      // Arrange
      const { client } = start({ open: false, pane: 'designs' }, []);

      // Act
      await drawn(client, [aDeck()]);

      // Assert
      expect(kept()).toEqual(
        expect.objectContaining({ open: true, pane: 'presentations', deck: 'deck-1' }),
      );
    });

    it('switches an open pane to the design that arrived', async () => {
      // Arrange
      const { client } = start({ pane: 'people' }, [aMockup()]);

      // Act
      await drawn(client, [aMockup(), aDeck()]);

      // Assert
      expect(kept()).toEqual(expect.objectContaining({ pane: 'presentations', deck: 'deck-1' }));
    });

    it('shows the newest of several that arrive together, all with tabs', async () => {
      // Arrange
      const { client } = start({ open: false }, []);

      // Act
      await drawn(client, [aMockup(), aMockup({ id: 'design-2', title: 'Cart' }), aDeck()]);

      // Assert
      expect(kept()).toEqual(
        expect.objectContaining({
          pane: 'presentations',
          deck: 'deck-1',
          designs: ['design-1', 'design-2', 'deck-1'],
        }),
      );
    });

    it('shows the new version of the design that is open without the user doing anything', async () => {
      // Arrange
      const { client } = start({ designs: ['design-1'], design: 'design-1' });
      await frame();

      // Act
      await drawn(client, [aMockup({ version: 2, title: 'Checkout v2' })]);

      // Assert
      expect(await screen.findByRole('tab', { name: 'Ada · Checkout v2' })).toBeTruthy();
    });

    it('does not open anything for the designs the office already had when it loaded', async () => {
      // Arrange / Act
      start({ open: false, pane: 'terminal' });

      // Assert
      expect(kept()).toEqual(expect.objectContaining({ open: false, designs: [] }));
    });

    it('does not switch the pane while the user types, but adds the tab', async () => {
      // Arrange
      const { client } = start({ pane: 'people' }, []);
      const field = document.body.appendChild(document.createElement('textarea'));
      field.focus();

      // Act
      await drawn(client, [aMockup()]);
      field.remove();

      // Assert
      expect(kept()).toEqual(expect.objectContaining({ pane: 'people', designs: ['design-1'] }));
    });

    it('also holds back for a content-editable field', async () => {
      // Arrange
      const { client } = start({ pane: 'people' }, []);
      const field = document.body.appendChild(document.createElement('div'));
      field.setAttribute('contenteditable', 'true');
      field.tabIndex = 0;
      field.focus();

      // Act
      await drawn(client, [aMockup()]);
      field.remove();

      // Assert
      expect(kept().pane).toBe('people');
    });

    it('leaves the dock of the floor the user is on alone for a design drawn on another floor', async () => {
      // Arrange
      const { client } = start({ open: false, pane: 'terminal' }, []);

      // Act
      await drawn(client, [aMockup({ floorId: 'floor-2' })]);

      // Assert
      expect(kept()).toEqual(
        expect.objectContaining({ open: false, pane: 'terminal', designs: ['design-1'] }),
      );
    });

    it('opens, once, the newest design drawn on a floor while the user was away when they open it', async () => {
      // Arrange
      const { client, user } = renderWithOffice(
        <>
          <Dock />
          <Link to="/floors/floor-2">billing</Link>
          <Link to="/floors/floor-1">main</Link>
        </>,
        {
          client: new FakeOfficeClient(),
          snapshot: aSnapshot({ ...TWO_FLOORS, tasks: [aTask()] }),
          route: '/floors/floor-1',
          path: '/floors/:floorId',
        },
      );
      localStorage.removeItem(DOCK_KEY);
      await drawn(client, [
        aMockup({ id: 'old', floorId: 'floor-2' }),
        aDeck({ id: 'newest', floorId: 'floor-2' }),
      ]);
      const away = kept();

      // Act
      await user.click(screen.getByRole('link', { name: 'billing' }));
      const arrived = kept();
      await user.click(screen.getByRole('button', { name: 'Close the dock' }));
      await user.click(screen.getByRole('link', { name: 'main' }));
      await user.click(screen.getByRole('link', { name: 'billing' }));

      // Assert
      expect({
        away: away.open,
        arrived: [arrived.open, arrived.pane, arrived.deck],
        again: kept().open,
      }).toEqual({
        away: false,
        arrived: [true, 'presentations', 'newest'],
        again: false,
      });
    });

    describe('across floors', () => {
      const withLinks = (edit?: ComponentProps<typeof Edit>) => {
        const rendered = renderWithOffice(
          <>
            <Dock />
            <Link to="/floors/floor-2">billing</Link>
            <Link to="/floors/floor-1">main</Link>
            {edit && <Edit {...edit} />}
          </>,
          {
            client: new FakeOfficeClient(),
            snapshot: aSnapshot({ ...TWO_FLOORS, tasks: [aTask()] }),
            route: '/floors/floor-1',
            path: '/floors/:floorId',
          },
        );
        localStorage.removeItem(DOCK_KEY);
        return rendered;
      };
      const snapshotOf = async (client: FakeOfficeClient, designs: DesignView[]) =>
        drawn(client, designs);

      it('does not open the dock for a design deleted while the user was away', async () => {
        // Arrange
        const { client, user } = withLinks();
        await snapshotOf(client, [aMockup({ floorId: 'floor-2' })]);
        await snapshotOf(client, []);

        // Act
        await user.click(screen.getByRole('link', { name: 'billing' }));

        // Assert
        expect(kept()).toEqual(expect.objectContaining({ open: false, pane: 'terminal' }));
      });

      it('does not bring back a tab the user closed while away', async () => {
        // Arrange
        const { client, user } = withLinks({
          label: 'close tab',
          edit: (now) => ({ ...now, designs: [] }),
        });
        await snapshotOf(client, [aMockup({ floorId: 'floor-2' })]);
        await user.click(screen.getByRole('button', { name: 'close tab' }));

        // Act
        await user.click(screen.getByRole('link', { name: 'billing' }));

        // Assert
        expect(kept()).toEqual(expect.objectContaining({ open: false, designs: [] }));
      });

      it('does nothing when the design is already the one shown in the open dock', async () => {
        // Arrange
        const { client, user } = withLinks({
          label: 'show it',
          edit: (now) => ({ ...now, open: true, pane: 'designs', design: 'design-1' }),
        });
        await snapshotOf(client, [aMockup({ floorId: 'floor-2' })]);
        await user.click(screen.getByRole('button', { name: 'show it' }));
        const before = kept();

        // Act
        await user.click(screen.getByRole('link', { name: 'billing' }));

        // Assert
        expect(kept()).toEqual(before);
      });

      it('keeps the tabs of the floor the user works on when a busy floor draws many', async () => {
        // Arrange
        const { client } = withLinks();
        const busy = (count: number) =>
          Array.from({ length: count }, (_, at) =>
            aMockup({ id: `busy-${at}`, floorId: 'floor-2', title: `Busy ${at}` }),
          );
        await snapshotOf(client, [aMockup({ id: 'mine' })]);

        // Act
        await snapshotOf(client, [aMockup({ id: 'mine' }), ...busy(MAX_DESIGN_TABS)]);
        const full = kept().designs;
        await snapshotOf(client, [aMockup({ id: 'mine' }), ...busy(MAX_DESIGN_TABS + 1)]);

        // Assert
        expect([full.includes('mine'), full.length]).toEqual([true, MAX_DESIGN_TABS + 1]);
        expect(kept().designs).toEqual([
          'mine',
          ...busy(MAX_DESIGN_TABS + 1)
            .slice(1)
            .map((design) => design.id),
        ]);
      });
    });
  });
});
