import { screen, within } from '@testing-library/react';

import { aSnapshot } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { AppBar } from '../../app/shell/AppBar';
import { Dock } from '../../dock/Dock';
import { FloorPage } from './FloorPage';

const renderEmptyFloor = () =>
  renderWithOffice(
    <>
      <AppBar />
      <FloorPage />
      <Dock />
    </>,
    { snapshot: aSnapshot({ staff: [] }), route: '/floors/floor-1', path: '/floors/:floorId' },
  );

const card = () => screen.getByRole('region', { name: 'Nobody works on orders-api yet' });

/** The classes on an element, or on its ancestors up to `top`, that would lift it over something else. */
const lifts = (element: Element, top: Element) => {
  const lifted: string[] = [];
  for (let at: Element | null = element; at && at !== top; at = at.parentElement) {
    lifted.push(
      ...at.className.split(' ').filter((name) => /^(absolute|fixed|sticky|z-|-m[tblrxy]?-|-?translate)/.test(name)),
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
    const floorBox = screen.getByRole('region', { name: 'Office view' }).parentElement;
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
      controlsInFloor: controls.every((control) => floorBox?.contains(control) && !row?.contains(control)),
      hires: controls.length > 2,
    }).toEqual({ rowInPage: true, rowAfterFloor: true, lifted: [], controlsInFloor: true, hires: true });
  });

  it('becomes one line on a short window: its title and two buttons, with the body, the hint and the icon dropped', () => {
    // Arrange
    renderEmptyFloor();
    const region = card();

    // Act
    const shortHidden = (element: Element | null | undefined) =>
      element?.className.split(' ').includes('short:hidden') ?? false;

    // Assert
    expect({
      body: shortHidden(within(region).getByText(/^Start by brainstorming/)),
      hint: shortHidden(within(region).getByText('The chat is in the menu.').parentElement),
      icon: shortHidden(region.querySelector('svg')?.parentElement),
      title: shortHidden(within(region).getByRole('heading')),
      buttons: within(region)
        .getAllByRole('button')
        .map((button) => shortHidden(button) || shortHidden(button.parentElement)),
    }).toEqual({ body: true, hint: true, icon: true, title: false, buttons: [false, false] });
  });
});
