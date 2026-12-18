import { act, fireEvent, screen } from '@testing-library/react';
import { Link } from 'react-router-dom';

import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { FLOOR_LOOK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { Elevator } from './Elevator';
import {
  CLOSE_MS,
  FloorDoors,
  FloorDoorsProvider,
  HOLD_MS,
  motionAllowed,
  OPEN_MS,
  useTravel,
} from './FloorDoors';

const route = { route: '/floors/floor-1', path: '/floors/:floorId' };
const snapshot = aSnapshot({
  floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
});

function Lift() {
  return (
    <FloorDoorsProvider>
      <Elevator />
      <Link to="/floors/floor-2">elsewhere</Link>
      <FloorDoors />
    </FloorDoorsProvider>
  );
}

const called: { travel: ReturnType<typeof useTravel> } = { travel: () => undefined };

function Caller() {
  called.travel = useTravel();
  return null;
}

const doors = () => screen.queryByTestId('floor-doors');
const phase = () => doors()?.className.replace('floor-doors ', '') ?? 'open';
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function allowMotion(allowed: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: allowed && query.includes('no-preference'),
  }));
}

describe('FloorDoors', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('closes, changes the floor behind the doors, shows it, and opens', async () => {
    // Arrange
    allowMotion(true);
    renderWithOffice(<Lift />, { ...route, snapshot });

    // Act
    fireEvent.click(screen.getByRole('link', { name: /billing/ }));
    const closing = [
      phase(),
      locationSpy.current,
      screen.getByRole('link', { name: /billing/ }).querySelector('.elevator-called') !== null,
    ];
    await wait(CLOSE_MS);
    const closed = [phase(), locationSpy.current, doors()?.textContent];
    await wait(HOLD_MS);
    const opening = phase();
    await wait(OPEN_MS);

    // Assert
    expect({
      closing,
      closed,
      opening,
      open: phase(),
      called: document.querySelector('.elevator-called'),
    }).toEqual({
      closing: ['closing', '/floors/floor-1', true],
      closed: ['closed', '/floors/floor-2', '2billing'],
      opening: 'opening',
      open: 'open',
      called: null,
    });
  });

  it('shows the doors shut on a floor changed from elsewhere, then opens them', async () => {
    // Arrange
    allowMotion(true);
    renderWithOffice(<Lift />, { ...route, snapshot });

    // Act
    fireEvent.click(screen.getByRole('link', { name: 'elsewhere' }));
    const shut = [phase(), doors()?.textContent];
    await wait(HOLD_MS + OPEN_MS);

    // Assert
    expect({ shut, after: phase() }).toEqual({ shut: ['closed', '2billing'], after: 'open' });
  });

  it.each([
    ['the system asks for less motion', false, 'office'],
    ['the floor shows as a board', true, 'board'],
  ])('changes the floor at once when %s', (_case, allowed, look) => {
    // Arrange
    allowMotion(allowed);
    localStorage.setItem(FLOOR_LOOK_KEY, look);
    renderWithOffice(<Lift />, { ...route, snapshot });

    // Act
    fireEvent.click(screen.getByRole('link', { name: /billing/ }));

    // Assert
    expect({ doors: doors(), at: locationSpy.current }).toEqual({
      doors: null,
      at: '/floors/floor-2',
    });
  });

  it('leaves a click with a modifier, and one on the current floor, to the link', () => {
    // Arrange
    allowMotion(true);
    renderWithOffice(<Lift />, { ...route, snapshot });

    // Act
    fireEvent.click(screen.getByRole('link', { name: /orders-api/ }));
    fireEvent.click(screen.getByRole('link', { name: /billing/ }), { ctrlKey: true });

    // Assert
    expect(doors()).toBeNull();
  });

  it('changes the floor at once when called again during a ride', async () => {
    // Arrange
    allowMotion(true);
    const go = vi.fn();
    renderWithOffice(
      <FloorDoorsProvider>
        <Caller />
        <FloorDoors />
      </FloorDoorsProvider>,
      { ...route, snapshot },
    );
    act(() => called.travel({ n: 2, name: 'billing' }, () => undefined));

    // Act
    act(() => called.travel({ n: 1, name: 'orders-api' }, go));

    // Assert
    expect({ go: go.mock.calls.length, phase: phase() }).toEqual({ go: 1, phase: 'closing' });
  });

  it('counts a system without media queries as one that asks for less motion', () => {
    // Arrange
    vi.stubGlobal('matchMedia', undefined);

    // Act
    const allowed = motionAllowed();

    // Assert
    expect(allowed).toBe(false);
  });
});
