import { MAX_WALL_SCREENS } from '@cubo/contract/kernel/Apps';

import { WALL_HEIGHT } from './OfficeLayout';
import { wallGeom } from './WallLayout';

describe('wallGeom', () => {
  it('hangs the clock and the whiteboard from the corner when the wall has no screens', () => {
    // Act
    const geom = wallGeom(600, 0);

    // Assert
    expect(geom).toEqual({
      screens: [],
      clockCx: 36,
      clockCy: -WALL_HEIGHT + 30,
      boardX: 78,
      boardY: -WALL_HEIGHT + 4,
      boardW: 210,
      reserve: [6, 298],
    });
  });

  it('hangs each screen before the clock, moving the clock and the whiteboard along and widening the span free of windows', () => {
    // Act
    const geoms = Array.from({ length: MAX_WALL_SCREENS + 1 }, (_, count) => wallGeom(900, count));

    // Assert
    expect(
      geoms.map((geom) => ({
        screens: geom.screens.map((screen) => screen.x),
        clockCx: geom.clockCx,
        reserve: geom.reserve,
      })),
    ).toEqual([
      { screens: [], clockCx: 36, reserve: [6, 298] },
      { screens: [14], clockCx: 142, reserve: [6, 404] },
      { screens: [14, 120], clockCx: 248, reserve: [6, 510] },
      { screens: [14, 120, 226], clockCx: 354, reserve: [6, 616] },
    ]);
  });

  it('draws each screen the same size, below the top of the wall', () => {
    // Act
    const [screen] = wallGeom(900, 1).screens;

    // Assert
    expect(screen).toEqual({ x: 14, y: -WALL_HEIGHT + 8, width: 96, height: 64 });
  });

  it('narrows the screens on a short wall, down to the narrowest that still reads', () => {
    // Act
    const widths = [wallGeom(400, 2), wallGeom(300, 3)].map((geom) =>
      geom.screens.map((screen) => screen.width),
    );

    // Assert
    expect(widths).toEqual([
      [84, 84],
      [56, 56, 56],
    ]);
  });
});
