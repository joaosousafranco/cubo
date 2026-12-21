import { screen, within } from '@testing-library/react';

import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { AppBar } from '../../app/shell/AppBar';
import { Dock } from '../../components/dock/Dock';
import { FloorPage } from './FloorPage';

const FLOOR = aFloor({
  departments: [
    ...aFloor().departments,
    { id: 'lead', name: "Director's office", color: 'amber', director: true },
  ],
});

const renderEmptyFloor = () =>
  renderWithOffice(
    <>
      <AppBar />
      <FloorPage />
      <Dock />
    </>,
    {
      // Nobody works here, and only the director's office is drawn: a department nobody sits in is not.
      snapshot: aSnapshot({ floors: [FLOOR], staff: [] }),
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    },
  );

const card = () => screen.getByRole('region', { name: 'Nobody works on orders-api yet' });

/** The classes on an element, or on its ancestors up to `top`, that would lift it over something else. */
const lifts = (element: Element, top: Element) => {
  const lifted: string[] = [];
  for (let at: Element | null = element; at && at !== top; at = at.parentElement) {
    lifted.push(
      ...at.className
        .split(' ')
        .filter((name) => /^(absolute|fixed|sticky|z-|-m[tblrxy]?-|-?translate)/.test(name)),
    );
  }
  return lifted;
};

/*
 * jsdom lays nothing out, so the geometry rests on the layout itself: the card takes its own row in the floor page's
 * column, below the floor, instead of floating over it. Whatever the window (1280×600, 1280×800, 390×700), the zoom or
 * the scroll, the floor's Hire buttons, its zoom and its corner controls are drawn in the floor's box and the card in a
 * box after it, so no control can lie under the card. The browser check measured the same at each of those sizes.
 */
describe('EmptyFloorCard and the floor’s controls', () => {
  afterEach(() => localStorage.clear());

  it('takes its own row below the floor, so it covers none of the floor’s controls at any size', () => {
    // Arrange
    renderEmptyFloor();
    const floorBox = screen
      .getByRole('region', { name: 'Office view' })
      .closest('[data-floor-box]');
    const page = floorBox?.parentElement;
    const controls = [
      ...screen.getAllByRole('button', { name: 'Hire' }),
      screen.getByRole('button', { name: 'Zoom in' }),
      screen.getByRole('button', { name: 'Zoom out' }),
    ];

    // Act
    const row = card().closest('[data-floor-row]');

    // Assert
    expect({
      rowInPage: row !== null && row.parentElement === page,
      rowAfterFloor: row !== null && floorBox?.nextElementSibling === row,
      lifted: row && page ? lifts(card(), page) : ['no row'],
      controlsInFloor: controls.every(
        (control) => floorBox?.contains(control) && !row?.contains(control),
      ),
      hires: controls.length > 2,
    }).toEqual({
      rowInPage: true,
      rowAfterFloor: true,
      lifted: [],
      controlsInFloor: true,
      hires: true,
    });
  });

  /*
   * With the chat open beside the floor at 1280×800, the floor's column is about 530px wide while the window is wide, so
   * the card follows the column's width, not the window's: below 42rem it keeps its title, where the chat is and its
   * buttons, and its row never takes more than two fifths of the column. The browser check measured it at 1280×800,
   * 1280×700 and 1024×700 with the chat open.
   */
  it('follows the width of the floor’s column, not the window: in a narrow column it drops its icon and body', () => {
    // Arrange
    renderEmptyFloor();
    const region = card();
    const classes = (element: Element | null | undefined) => element?.className.split(' ') ?? [];
    const compactHidden = (element: Element | null | undefined) =>
      classes(element).includes('@max-2xl:hidden');

    // Act
    const row = region.closest('[data-floor-row]');

    // Assert
    expect({
      container: classes(row?.parentElement).includes('@container'),
      // A class check only: jsdom has no height. The browser check is what backs it, measuring the row at or under two
      // fifths of the column with both buttons reachable, at 1280×420 and 1024×420 with the chat open.
      capped: ['max-h-2/5', 'overflow-y-auto', 'scroll-pt-3', 'scroll-pb-3'].every((name) =>
        classes(row).includes(name),
      ),
      // Only the row's and the card's own classes: the hint's spans follow the window on purpose, since they name where
      // the window puts the chat, so their md: and lg: classes are left out.
      windowLayout: [...classes(row), ...classes(region)].filter((name) =>
        /^(max-)?(sm|md|lg):/.test(name),
      ),
      body: compactHidden(within(region).getByText(/^Start by brainstorming/)),
      hint: compactHidden(within(region).getByText('The chat is in the menu.').parentElement),
      icon: compactHidden(region.querySelector('svg')?.parentElement),
      title: compactHidden(within(region).getByRole('heading')),
      buttons: within(region)
        .getAllByRole('button')
        .map((button) => compactHidden(button) || compactHidden(button.parentElement)),
    }).toEqual({
      container: true,
      capped: true,
      windowLayout: [],
      body: true,
      hint: false,
      icon: true,
      title: false,
      buttons: [false, false],
    });
  });

  it('becomes one line on a short window in a wide column: its title and two buttons, with the body, the hint and the icon dropped', () => {
    // Arrange
    renderEmptyFloor();
    const region = card();

    // Act
    const shortWideHidden = (element: Element | null | undefined) => {
      const names = element?.className.split(' ') ?? [];
      return names.includes('short:@2xl:hidden') || names.includes('short:hidden');
    };

    // Assert
    expect({
      row: region.className.split(' ').includes('short:@2xl:flex-row'),
      body: shortWideHidden(within(region).getByText(/^Start by brainstorming/)),
      hint: shortWideHidden(within(region).getByText('The chat is in the menu.').parentElement),
      icon: shortWideHidden(region.querySelector('svg')?.parentElement),
      title: shortWideHidden(within(region).getByRole('heading')),
      buttons: within(region)
        .getAllByRole('button')
        .map((button) => shortWideHidden(button) || shortWideHidden(button.parentElement)),
    }).toEqual({
      row: true,
      body: true,
      hint: true,
      icon: true,
      title: false,
      buttons: [false, false],
    });
  });

  /*
   * With a wide side pane the floor's column can be 260px or less, and a button that cannot wrap keeps its full label's
   * width and spills past both edges of the card ("The chat is open, on the right" measured 244px in a 216px card, and
   * 265px in Portuguese). So each button takes at most the card's width, wraps its label onto more lines and grows in
   * height to hold them, never below its usual height (its padding is small enough that a one-line label, border
   * included, still measures that height), and its icon keeps its size beside the wrapped label.
   */
  it('keeps its buttons inside the card in a narrow column: they take at most its width and wrap their labels', () => {
    // Arrange
    renderEmptyFloor();
    const region = card();
    const classes = (element: Element | null | undefined) => [...(element?.classList ?? [])];

    // Act
    const buttons = within(region)
      .getAllByRole('button')
      .map((button) => {
        const names = classes(button);
        return {
          fitsCard: names.includes('max-w-full'),
          wraps: names.includes('whitespace-normal') && !names.includes('whitespace-nowrap'),
          grows:
            names.includes('h-auto') &&
            names.includes('min-h-9') &&
            names.includes('py-1.5') &&
            names.includes('pointer-coarse:h-auto') &&
            names.includes('pointer-coarse:min-h-10') &&
            !names.some((name) => /^(pointer-coarse:)?h-(9|10)$/.test(name)),
          icon: [...button.querySelectorAll('svg')].every((icon) =>
            classes(icon).includes('shrink-0'),
          ),
        };
      });

    // Assert
    expect(buttons).toEqual([
      { fitsCard: true, wraps: true, grows: true, icon: true },
      { fitsCard: true, wraps: true, grows: true, icon: true },
    ]);
  });

  /*
   * On a short window in a narrow column (390×600, or 1280×600 with a side pane open), a one-line card would put the
   * title beside the buttons and squeeze it to a word per line. So the short window's rules that make the card one line
   * and drop the hint only apply when the column is wide too, and there the title keeps a real starting width beside the
   * buttons. The browser check measured 390×600 and 1280×600 with the side pane at about 750px and 900px wide.
   */
  it('stays stacked on a short window in a narrow column: title, hint and buttons, with the body and the icon dropped', () => {
    // Arrange
    renderEmptyFloor();
    const region = card();
    const classes = (element: Element | null | undefined) => [...(element?.classList ?? [])];
    const narrowShortHidden = (element: Element | null | undefined) =>
      classes(element).some((name) => name === '@max-2xl:hidden' || name === 'short:hidden');
    const heading = within(region).getByRole('heading');

    // Act
    const shortOnly = [region, ...region.querySelectorAll('*')].flatMap((element) =>
      classes(element).filter(
        (name) => name.startsWith('short:') && !name.startsWith('short:@2xl:'),
      ),
    );

    // Assert
    expect({
      shortOnly,
      body: narrowShortHidden(within(region).getByText(/^Start by brainstorming/)),
      hint: narrowShortHidden(within(region).getByText('The chat is in the menu.').parentElement),
      icon: narrowShortHidden(region.querySelector('svg')?.parentElement),
      title: narrowShortHidden(heading) || narrowShortHidden(heading.parentElement),
      titleWidth: classes(heading.parentElement).includes('short:@2xl:basis-48'),
    }).toEqual({
      shortOnly: ['short:py-2', 'short:hidden', 'short:hidden'],
      body: true,
      hint: false,
      icon: true,
      title: false,
      titleWidth: true,
    });
  });
});
