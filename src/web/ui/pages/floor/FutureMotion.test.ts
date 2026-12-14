import {
  BOUNCE,
  bounce,
  clampView,
  FRICTION,
  fitScale,
  glide,
  HOME,
  HOME_K,
  HOME_LIFT,
  MAX_K,
  MIN_K,
  panBy,
  panelBounds,
  toDrawing,
  velocityOf,
  visibleBox,
  zoomAround,
} from './FutureMotion';

const BOX = { width: 1440, height: 450 };

describe('FutureMotion', () => {
  it('opens zoomed out with the base’s middle a little above the drawing’s', () => {
    // Act
    const middle = { x: 720 * HOME.k + HOME.x, y: 450 * HOME.k + HOME.y };

    // Assert
    expect({ k: HOME.k, middle }).toEqual({ k: HOME_K, middle: { x: 720, y: 450 - HOME_LIFT } });
  });

  it('fits the drawing in its box by its tighter side, and at one to one before the box is laid out', () => {
    // Act
    const scales = [fitScale(BOX), fitScale({ width: 720, height: 900 }), fitScale({ width: 0, height: 0 })];

    // Assert
    expect(scales).toEqual([0.5, 0.5, 1]);
  });

  it('finds the drawing point under a point on screen, minding the bands either side', () => {
    // Act
    const point = toDrawing(BOX, { x: 720, y: 225 });
    const corner = toDrawing(BOX, { x: 360, y: 0 });

    // Assert
    expect({ point, corner }).toEqual({ point: { x: 720, y: 450 }, corner: { x: 0, y: 0 } });
  });

  it('keeps the base’s middle within reach when moved too far', () => {
    // Act
    const far = clampView({ x: 5000, y: -5000, k: 1 });
    const near = clampView({ x: 100, y: 50, k: 1 });

    // Assert
    expect({ far, near }).toEqual({ far: { x: 720, y: -450, k: 1 }, near: { x: 100, y: 50, k: 1 } });
  });

  it('zooms around a point, keeping it where it is, within the limits', () => {
    // Act
    const twice = zoomAround({ x: 0, y: 0, k: 1 }, 2, { x: 720, y: 450 });
    const most = zoomAround({ x: 0, y: 0, k: 1 }, 10, { x: 0, y: 0 });
    const least = zoomAround({ x: 0, y: 0, k: 1 }, 0.1, { x: 0, y: 0 });

    // Assert
    expect({ twice, most: most.k, least: least.k }).toEqual({
      twice: { x: -720, y: -450, k: 2 },
      most: MAX_K,
      least: MIN_K,
    });
  });

  it('moves the view by drawing units', () => {
    // Act
    const moved = panBy({ x: 0, y: 0, k: 1 }, 30, -20);

    // Assert
    expect(moved).toEqual({ x: 30, y: -20, k: 1 });
  });

  it('works out the part of the drawing a box shows', () => {
    // Act
    const whole = visibleBox({ x: 0, y: 0, k: 1 }, { width: 0, height: 0 });
    const wide = visibleBox({ x: 0, y: 0, k: 1 }, BOX);
    const zoomed = visibleBox({ x: -720, y: -450, k: 2 }, { width: 1440, height: 900 });

    // Assert
    expect({ whole, wide, zoomed }).toEqual({
      whole: { x: 0, y: 0, width: 1440, height: 900 },
      wide: { x: -720, y: 0, width: 2880, height: 900 },
      zoomed: { x: 360, y: 225, width: 720, height: 450 },
    });
  });

  it('measures a fling from the last tenth of a second of the drag', () => {
    // Act
    const none = velocityOf([]);
    const still = velocityOf([{ x: 5, y: 5, t: 10 }]);
    const fling = velocityOf([
      { x: 0, y: 0, t: 0 },
      { x: 100, y: 0, t: 100 },
      { x: 200, y: 50, t: 150 },
    ]);

    // Assert
    expect({ none, still, fling }).toEqual({ none: { x: 0, y: 0 }, still: { x: 0, y: 0 }, fling: { x: 2, y: 1 } });
  });

  it('slows a glide each frame until it rests', () => {
    // Act
    const going = glide({ x: 1, y: 0 }, 16);
    const resting = glide({ x: 0.01, y: 0 }, 16);

    // Assert
    expect({ going, resting: resting.moving }).toEqual({
      going: { step: { x: FRICTION * 16, y: 0 }, velocity: { x: FRICTION, y: 0 }, moving: true },
      resting: false,
    });
  });

  it('bounces a panel back off the edges of its box, slower', () => {
    // Arrange
    const bounds = { minX: 0, maxX: 100, minY: 0, maxY: 100 };

    // Act
    const low = bounce({ x: -10, y: 120 }, { x: -2, y: 2 }, bounds);
    const inside = bounce({ x: 50, y: 50 }, { x: 1, y: -1 }, bounds);

    // Assert
    expect({ low, inside }).toEqual({
      low: { at: { x: 0, y: 100 }, velocity: { x: 2 * BOUNCE, y: -2 * BOUNCE } },
      inside: { at: { x: 50, y: 50 }, velocity: { x: 1, y: -1 } },
    });
  });

  it('lets a panel move anywhere wholly inside its box, or anywhere at all before the box is laid out', () => {
    // Arrange
    const panel = { x: 20, y: 30, width: 100, height: 50 };

    // Act
    const kept = panelBounds(panel, { x: 0, y: 0, width: 500, height: 400 }, { x: 5, y: 5 });
    const free = panelBounds(panel, { x: 0, y: 0, width: 0, height: 0 }, { x: 0, y: 0 });

    // Assert
    expect({ kept, free }).toEqual({
      kept: { minX: -15, maxX: 385, minY: -25, maxY: 325 },
      free: { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity },
    });
  });
});
